import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
    detectSessionInUrl: false,
  },
});

const ROLES_VALIDOS = ["superadmin", "coordinador", "tecnico"];

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  /* CORS */
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: corsHeaders });
  }

  try {
    /* Solo POST */
    if (req.method !== "POST") {
      return json({ error: "Método no permitido." }, 405);
    }

    /* Obtener JWT del usuario */
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return json({ error: "Falta el token de autenticación." }, 401);
    }

    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) {
      return json({ error: "Token de autenticación no válido." }, 401);
    }

    /* Validar usuario de Supabase Auth */
    const { data: authData, error: authError } =
      await supabaseAdmin.auth.getUser(token);

    if (authError || !authData?.user) {
      console.error("Error autenticando usuario:", authError);
      return json({ error: "Sesión no válida o caducada." }, 401);
    }

    const userId = authData.user.id;

    /* Comprobar perfil y permisos */
    const { data: me, error: meError } = await supabaseAdmin
      .from("usuarios")
      .select("id,nombre,email,rol,activo")
      .eq("id", userId)
      .single();

    if (meError || !me) {
      return json({ error: "Usuario no encontrado." }, 403);
    }

    /* Solo Superadmin activo */
    if (me.rol !== "superadmin" || me.activo !== true) {
      return json(
        { error: "Solo un Superadmin activo puede gestionar usuarios." },
        403,
      );
    }

    /* Leer JSON */
    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return json({ error: "Solicitud JSON no válida." }, 400);
    }

    const action = String(body?.action ?? "").trim().toLowerCase();

    /* =========================================
     * LISTAR USUARIOS
     * ========================================= */
    if (action === "list") {
      const { data, error } = await supabaseAdmin
        .from("usuarios")
        .select("id,nombre,email,rol,activo,debeCambiarPassword,creado")
        .order("creado", { ascending: true });

      if (error) throw error;

      return json({ ok: true, users: data ?? [] });
    }

    /* =========================================
     * CREAR USUARIO
     * ========================================= */
    if (action === "create") {
      const nombre = String(body.nombre ?? "").trim();
      const email = String(body.email ?? "").trim().toLowerCase();
      const rol = String(body.rol ?? "").trim().toLowerCase();
      const password = String(body.password ?? "");

      if (!nombre) {
        return json({ error: "El nombre es obligatorio." }, 400);
      }

      if (!email || !email.includes("@")) {
        return json({ error: "El email no es válido." }, 400);
      }

      if (password.length < 8) {
        return json(
          { error: "La contraseña debe tener al menos 8 caracteres." },
          400,
        );
      }

      if (!ROLES_VALIDOS.includes(rol)) {
        return json({ error: "Rol no válido." }, 400);
      }

      const { data: created, error: createError } =
        await supabaseAdmin.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
        });

      if (createError || !created.user) {
        throw (
          createError ?? new Error("No se pudo crear el usuario de Auth.")
        );
      }

      const { error: profileError } = await supabaseAdmin
        .from("usuarios")
        .insert({
          id: created.user.id,
          nombre,
          email,
          rol,
          activo: true,
          debeCambiarPassword: true,
        });

      if (profileError) {
        await supabaseAdmin.auth.admin.deleteUser(created.user.id);
        throw profileError;
      }

      return json({ ok: true, id: created.user.id });
    }

    /* =========================================
     * ACCIONES QUE NECESITAN ID
     * ========================================= */
    const id = String(body.id ?? "").trim();

    if (!id) {
      return json({ error: "Falta el id del usuario." }, 400);
    }

    /* PROTEGER PROPIA CUENTA */
    if (id === userId && ["delete", "deactivate"].includes(action)) {
      return json(
        { error: "No puedes desactivar ni eliminar tu propia cuenta." },
        400,
      );
    }

    /* =========================================
     * ACTIVAR / DESACTIVAR
     * ========================================= */
    if (action === "activate" || action === "deactivate") {
      const activo = action === "activate";

      /* Si vamos a desactivar, comprobar que no sea el último Superadmin activo. */
      if (!activo) {
        const { data: target, error: targetError } = await supabaseAdmin
          .from("usuarios")
          .select("id,rol,activo")
          .eq("id", id)
          .single();

        if (targetError || !target) {
          return json({ error: "Usuario no encontrado." }, 404);
        }

        if (target.rol === "superadmin" && target.activo === true) {
          const { count, error: countError } = await supabaseAdmin
            .from("usuarios")
            .select("id", { count: "exact", head: true })
            .eq("rol", "superadmin")
            .eq("activo", true);

          if (countError) throw countError;

          if ((count ?? 0) <= 1) {
            return json(
              { error: "No puedes desactivar al último Superadmin activo." },
              400,
            );
          }
        }
      }

      const { error } = await supabaseAdmin
        .from("usuarios")
        .update({ activo })
        .eq("id", id);

      if (error) throw error;

      return json({ ok: true });
    }

    /* =========================================
     * MODIFICAR USUARIO
     * ========================================= */
    if (action === "update") {
      const nombre = String(body.nombre ?? "").trim();
      const email = String(body.email ?? "").trim().toLowerCase();
      const rol = String(body.rol ?? "").trim().toLowerCase();

      if (!nombre) {
        return json({ error: "El nombre es obligatorio." }, 400);
      }

      if (!email || !email.includes("@")) {
        return json({ error: "El email no es válido." }, 400);
      }

      if (!ROLES_VALIDOS.includes(rol)) {
        return json({ error: "Rol no válido." }, 400);
      }

      const { data: target, error: targetError } = await supabaseAdmin
        .from("usuarios")
        .select("id,rol,activo")
        .eq("id", id)
        .single();

      if (targetError || !target) {
        return json({ error: "Usuario no encontrado." }, 404);
      }

      /* No permitir que un Superadmin se quite su propio rol. */
      if (id === userId && rol !== "superadmin") {
        return json(
          { error: "No puedes cambiar tu propio rol de Superadmin." },
          400,
        );
      }

      /* Proteger último Superadmin activo. */
      if (
        target.rol === "superadmin" &&
        rol !== "superadmin" &&
        target.activo === true
      ) {
        const { count, error: countError } = await supabaseAdmin
          .from("usuarios")
          .select("id", { count: "exact", head: true })
          .eq("rol", "superadmin")
          .eq("activo", true);

        if (countError) throw countError;

        if ((count ?? 0) <= 1) {
          return json(
            { error: "No puedes quitar el rol al último Superadmin activo." },
            400,
          );
        }
      }

      /* Actualizar email en Auth */
      const { error: authUpdateError } =
        await supabaseAdmin.auth.admin.updateUserById(id, {
          email,
          email_confirm: true,
        });

      if (authUpdateError) throw authUpdateError;

      /* Actualizar perfil */
      const { error } = await supabaseAdmin
        .from("usuarios")
        .update({ nombre, email, rol })
        .eq("id", id);

      if (error) throw error;

      return json({ ok: true });
    }

    /* =========================================
     * RESTABLECER CONTRASEÑA (NUEVO)
     * El Superadmin pone una contraseña temporal; el usuario
     * tendrá que cambiarla en su próximo acceso.
     * No usa correo electrónico.
     * ========================================= */
    if (action === "reset_password") {
      const password = String(body.password ?? "");

      if (password.length < 8) {
        return json(
          {
            error:
              "La contraseña temporal debe tener al menos 8 caracteres.",
          },
          400,
        );
      }

      if (id === userId) {
        return json(
          {
            error:
              "Para cambiar tu propia contraseña usa «Cambiar contraseña».",
          },
          400,
        );
      }

      const { data: target, error: targetError } = await supabaseAdmin
        .from("usuarios")
        .select("id")
        .eq("id", id)
        .single();

      if (targetError || !target) {
        return json({ error: "Usuario no encontrado." }, 404);
      }

      const { error: passError } =
        await supabaseAdmin.auth.admin.updateUserById(id, { password });

      if (passError) throw passError;

      const { error: flagError } = await supabaseAdmin
        .from("usuarios")
        .update({ debeCambiarPassword: true })
        .eq("id", id);

      if (flagError) throw flagError;

      return json({ ok: true });
    }

    /* =========================================
     * ELIMINAR USUARIO
     * ========================================= */
    if (action === "delete") {
      if (id === userId) {
        return json({ error: "No puedes eliminar tu propia cuenta." }, 400);
      }

      const { data: target, error: targetError } = await supabaseAdmin
        .from("usuarios")
        .select("id,rol,activo")
        .eq("id", id)
        .single();

      if (targetError || !target) {
        return json({ error: "Usuario no encontrado." }, 404);
      }

      /* Proteger último Superadmin activo */
      if (target.rol === "superadmin" && target.activo === true) {
        const { count, error: countError } = await supabaseAdmin
          .from("usuarios")
          .select("id", { count: "exact", head: true })
          .eq("rol", "superadmin")
          .eq("activo", true);

        if (countError) throw countError;

        if ((count ?? 0) <= 1) {
          return json(
            { error: "No puedes eliminar al último Superadmin activo." },
            400,
          );
        }
      }

      /* Primero eliminar Auth */
      const { error: authDeleteError } =
        await supabaseAdmin.auth.admin.deleteUser(id);

      if (authDeleteError) throw authDeleteError;

      /* Después eliminar perfil */
      const { error: profileDeleteError } = await supabaseAdmin
        .from("usuarios")
        .delete()
        .eq("id", id);

      if (profileDeleteError) throw profileDeleteError;

      return json({ ok: true });
    }

    /* ACCIÓN DESCONOCIDA */
    return json({ error: "Acción no reconocida." }, 400);
  } catch (error) {
    console.error("admin-users error:", error);

    return json(
      {
        error: error instanceof Error ? error.message : "Error interno",
      },
      500,
    );
  }
});
