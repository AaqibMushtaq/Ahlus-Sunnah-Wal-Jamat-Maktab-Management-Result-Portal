// Supabase Edge Function: manage-maktab-account
// Deploy with: supabase functions deploy manage-maktab-account
// Runs strictly server-side using SUPABASE_SERVICE_ROLE_KEY (never exposed to browser/Vite).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface ManagePayload {
  action: 'create' | 'update' | 'reset_password' | 'set_status';
  profileId?: string;
  maktabId?: string;
  fullName?: string;
  email?: string;
  password?: string;
  status?: 'active' | 'suspended';
  mustChangePassword?: boolean;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return new Response(JSON.stringify({ error: 'Server environment is missing Supabase secrets.' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const authHeader = req.headers.get('Authorization') ?? '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized: missing Bearer access token.', code: 'MISSING_TOKEN' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    // Caller-scoped JWT client so auth.uid() is the verified super_admin inside prevent_profile_privilege_escalation().
    const callerClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data: userData, error: userErr } = await adminClient.auth.getUser(token);
    if (userErr || !userData?.user) {
      return new Response(
        JSON.stringify({
          error: `Unauthorized: invalid or expired session (${userErr?.message || 'no user'}). Please sign out and sign in again.`,
          code: 'INVALID_SESSION',
        }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    const { data: callerProfile, error: profErr } = await adminClient
      .from('profiles')
      .select('id, role, status, is_active')
      .eq('id', userData.user.id)
      .single();

    if (
      profErr ||
      !callerProfile ||
      callerProfile.role !== 'super_admin' ||
      callerProfile.status !== 'active' ||
      !callerProfile.is_active
    ) {
      return new Response(JSON.stringify({ error: 'Forbidden: active super_admin role required.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = (await req.json()) as ManagePayload;

    if (body.action === 'create') {
      if (!body.email || !body.password || body.password.length < 8 || !body.maktabId || !body.fullName) {
        return new Response(
          JSON.stringify({ error: 'email, fullName, maktabId, and password (min 8 chars) are required.' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
        email: body.email.trim().toLowerCase(),
        password: body.password,
        email_confirm: true,
        user_metadata: { full_name: body.fullName.trim() },
      });
      if (createErr || !created.user) {
        return new Response(JSON.stringify({ error: createErr?.message || 'Could not create auth user.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const { error: upsertErr } = await callerClient.from('profiles').upsert({
        id: created.user.id,
        full_name: body.fullName.trim(),
        email: body.email.trim().toLowerCase(),
        role: 'maktab_admin',
        maktab_id: body.maktabId,
        status: 'active',
        is_active: true,
        must_change_password: Boolean(body.mustChangePassword),
        updated_at: new Date().toISOString(),
      });
      if (upsertErr) {
        return new Response(JSON.stringify({ error: upsertErr.message }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      await adminClient.from('audit_logs').insert({
        maktab_id: body.maktabId,
        actor_id: callerProfile.id,
        action: 'ADMIN_ACCOUNT_CREATED',
        entity_type: 'profile',
        entity_id: created.user.id,
        details: { email: body.email.trim().toLowerCase(), maktab_id: body.maktabId },
      });

      return new Response(JSON.stringify({ ok: true, id: created.user.id }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (body.action === 'update') {
      if (!body.profileId) {
        return new Response(JSON.stringify({ error: 'profileId is required.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      if (body.email) {
        const { error: emailErr } = await adminClient.auth.admin.updateUserById(body.profileId, {
          email: body.email.trim().toLowerCase(),
        });
        if (emailErr) {
          return new Response(JSON.stringify({ error: emailErr.message }), {
            status: 400,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }
      }
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (body.fullName) patch.full_name = body.fullName.trim();
      if (body.email) patch.email = body.email.trim().toLowerCase();
      if (body.maktabId) patch.maktab_id = body.maktabId;

      const { error: updErr } = await callerClient.from('profiles').update(patch).eq('id', body.profileId);
      if (updErr) {
        return new Response(JSON.stringify({ error: updErr.message }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      await adminClient.from('audit_logs').insert({
        maktab_id: body.maktabId ?? null,
        actor_id: callerProfile.id,
        action: 'ADMIN_ACCOUNT_UPDATED',
        entity_type: 'profile',
        entity_id: body.profileId,
      });
      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (body.action === 'reset_password') {
      if (!body.profileId || !body.password || body.password.length < 8) {
        return new Response(JSON.stringify({ error: 'profileId and password (min 8 chars) are required.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const { error: pwErr } = await adminClient.auth.admin.updateUserById(body.profileId, {
        password: body.password,
      });
      if (pwErr) {
        return new Response(JSON.stringify({ error: pwErr.message }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const { data: existing } = await adminClient
        .from('profiles')
        .select('password_reset_count, maktab_id')
        .eq('id', body.profileId)
        .single();
      const nextCount = Number(existing?.password_reset_count ?? 0) + 1;
      await callerClient
        .from('profiles')
        .update({
          last_password_reset_at: new Date().toISOString(),
          password_reset_count: nextCount,
          must_change_password: body.mustChangePassword ?? false,
          updated_at: new Date().toISOString(),
        })
        .eq('id', body.profileId);

      await adminClient.from('audit_logs').insert({
        maktab_id: existing?.maktab_id ?? null,
        actor_id: callerProfile.id,
        action: 'ADMIN_PASSWORD_RESET',
        entity_type: 'profile',
        entity_id: body.profileId,
      });
      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (body.action === 'set_status') {
      if (!body.profileId || (body.status !== 'active' && body.status !== 'suspended')) {
        return new Response(JSON.stringify({ error: 'profileId and status (active|suspended) are required.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const isActive = body.status === 'active';
      const { error: stErr } = await callerClient
        .from('profiles')
        .update({
          status: body.status,
          is_active: isActive,
          updated_at: new Date().toISOString(),
        })
        .eq('id', body.profileId);
      if (stErr) {
        return new Response(JSON.stringify({ error: stErr.message }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      await adminClient.from('audit_logs').insert({
        actor_id: callerProfile.id,
        action: 'ADMIN_ACCOUNT_STATUS_CHANGED',
        entity_type: 'profile',
        entity_id: body.profileId,
        details: { status: body.status },
      });
      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ error: `Unknown action: ${body.action}` }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Unexpected server error.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
