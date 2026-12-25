// Supabase Edge Function: manage-maktab-account
// Deploy via CLI:
//   npx supabase functions deploy manage-maktab-account
// (If gateway rejects valid user JWTs with sb_publishable_ keys, re-deploy with:
//   npx supabase functions deploy manage-maktab-account --no-verify-jwt
//  — function code still strictly enforces Bearer token + active super_admin role.)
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
  maktabId?: string | null;
  fullName?: string;
  email?: string;
  password?: string;
  status?: 'active' | 'suspended';
  mustChangePassword?: boolean;
}

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function pgError(
  status: number,
  step: string,
  err: { message?: string; code?: string; details?: string; hint?: string } | null | undefined
): Response {
  const message = err?.message || 'Database or Auth error.';
  return jsonResponse(
    {
      error: message,
      message,
      code: err?.code ?? null,
      details: err?.details ?? null,
      hint: err?.hint ?? null,
      step,
    },
    status
  );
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
      return jsonResponse(
        { error: 'Server environment is missing Supabase secrets.', step: 'env_check' },
        500
      );
    }

    const authHeader = req.headers.get('Authorization') ?? '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) {
      return jsonResponse(
        { error: 'Unauthorized: missing Bearer access token.', code: 'MISSING_TOKEN', step: 'auth_header' },
        401
      );
    }

    const noPersistAuth = {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    };

    const adminClient = createClient(supabaseUrl, serviceRoleKey, { auth: noPersistAuth });
    // Caller-scoped JWT client so auth.uid() resolves cleanly inside RLS & prevent_profile_privilege_escalation().
    const callerClient = createClient(supabaseUrl, anonKey, {
      auth: noPersistAuth,
      global: { headers: { Authorization: `Bearer ${token}`, apikey: anonKey } },
    });

    const { data: userData, error: userErr } = await adminClient.auth.getUser(token);
    if (userErr || !userData?.user) {
      return jsonResponse(
        {
          error: `Unauthorized: invalid or expired session (${userErr?.message || 'no user'}). Please sign out and sign in again.`,
          code: 'INVALID_SESSION',
          step: 'get_user',
        },
        401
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
      return jsonResponse(
        { error: 'Forbidden: active super_admin role required.', code: 'FORBIDDEN', step: 'verify_caller' },
        403
      );
    }

    const body = (await req.json()) as ManagePayload;

    if (body.action === 'create') {
      if (!body.email || !body.password || body.password.length < 8 || !body.maktabId || !body.fullName) {
        return jsonResponse(
          { error: 'email, fullName, maktabId, and password (min 8 chars) are required.', step: 'create_validate' },
          400
        );
      }

      const cleanEmail = body.email.trim().toLowerCase();
      const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
        email: cleanEmail,
        password: body.password,
        email_confirm: true,
        user_metadata: { full_name: body.fullName.trim() },
      });
      if (createErr || !created.user) {
        return pgError(400, 'create_auth_user', createErr);
      }

      // handle_new_user trigger inserts initial pending profile row; update via callerClient (uses profiles_update_super_admin RLS).
      const { data: updRows, error: updErr } = await callerClient
        .from('profiles')
        .update({
          full_name: body.fullName.trim(),
          email: cleanEmail,
          role: 'maktab_admin',
          maktab_id: body.maktabId,
          status: 'active',
          is_active: true,
          must_change_password: Boolean(body.mustChangePassword),
          updated_at: new Date().toISOString(),
        })
        .eq('id', created.user.id)
        .select('id');

      if (updErr) {
        return pgError(400, 'create_profile_update', updErr);
      }
      if (!updRows || updRows.length === 0) {
        // Trigger absent fallback: insert via service_role directly as active maktab_admin
        const { error: insErr } = await adminClient.from('profiles').insert({
          id: created.user.id,
          full_name: body.fullName.trim(),
          email: cleanEmail,
          role: 'maktab_admin',
          maktab_id: body.maktabId,
          status: 'active',
          is_active: true,
          must_change_password: Boolean(body.mustChangePassword),
          updated_at: new Date().toISOString(),
        });
        if (insErr) return pgError(400, 'create_profile_insert_fallback', insErr);
      }

      await adminClient.from('audit_logs').insert({
        maktab_id: body.maktabId,
        actor_id: callerProfile.id,
        action: 'ADMIN_ACCOUNT_CREATED',
        entity_type: 'profile',
        entity_id: created.user.id,
        details: { email: cleanEmail, maktab_id: body.maktabId },
      });

      return jsonResponse({ ok: true, id: created.user.id });
    }

    if (body.action === 'update') {
      if (!body.profileId) {
        return jsonResponse({ error: 'profileId is required.', step: 'update_validate' }, 400);
      }

      const { data: targetProfile, error: targetErr } = await adminClient
        .from('profiles')
        .select('id, role, maktab_id, email, full_name')
        .eq('id', body.profileId)
        .single();
      if (targetErr || !targetProfile) {
        return pgError(404, 'update_fetch_target', targetErr);
      }

      if (body.email && body.email.trim().toLowerCase() !== (targetProfile.email || '').toLowerCase()) {
        const { error: emailErr } = await adminClient.auth.admin.updateUserById(body.profileId, {
          email: body.email.trim().toLowerCase(),
        });
        if (emailErr) {
          return pgError(400, 'update_auth_email', emailErr);
        }
      }

      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (body.fullName !== undefined) patch.full_name = body.fullName.trim();
      if (body.email !== undefined) patch.email = body.email.trim().toLowerCase();
      // Never assign a single maktab_id to a super_admin row; only set maktab_id when explicitly changed.
      if (
        targetProfile.role !== 'super_admin' &&
        body.maktabId &&
        body.maktabId !== targetProfile.maktab_id
      ) {
        patch.maktab_id = body.maktabId;
      }

      const { data: updatedRows, error: updErr } = await callerClient
        .from('profiles')
        .update(patch)
        .eq('id', body.profileId)
        .select('id');

      if (updErr) {
        return pgError(400, 'update_profile', updErr);
      }
      if (!updatedRows || updatedRows.length === 0) {
        return jsonResponse(
          {
            error: 'Profile update matched 0 rows (RLS or missing target profile).',
            message: 'Profile update matched 0 rows (RLS or missing target profile).',
            code: 'NO_ROWS_UPDATED',
            step: 'update_profile_rls',
          },
          403
        );
      }

      await adminClient.from('audit_logs').insert({
        maktab_id: (patch.maktab_id as string | undefined) ?? targetProfile.maktab_id ?? null,
        actor_id: callerProfile.id,
        action: 'ADMIN_ACCOUNT_UPDATED',
        entity_type: 'profile',
        entity_id: body.profileId,
      });

      return jsonResponse({ ok: true });
    }

    if (body.action === 'reset_password') {
      if (!body.profileId || !body.password || body.password.length < 8) {
        return jsonResponse(
          { error: 'profileId and password (min 8 chars) are required.', step: 'reset_validate' },
          400
        );
      }
      const { error: pwErr } = await adminClient.auth.admin.updateUserById(body.profileId, {
        password: body.password,
      });
      if (pwErr) {
        return pgError(400, 'reset_auth_password', pwErr);
      }

      const { data: existing } = await adminClient
        .from('profiles')
        .select('password_reset_count, maktab_id')
        .eq('id', body.profileId)
        .single();
      const nextCount = Number(existing?.password_reset_count ?? 0) + 1;

      const { data: resetRows, error: profResetErr } = await callerClient
        .from('profiles')
        .update({
          last_password_reset_at: new Date().toISOString(),
          password_reset_count: nextCount,
          must_change_password: body.mustChangePassword ?? false,
          updated_at: new Date().toISOString(),
        })
        .eq('id', body.profileId)
        .select('id');

      if (profResetErr) {
        return pgError(400, 'reset_profile_meta', profResetErr);
      }
      if (!resetRows || resetRows.length === 0) {
        return jsonResponse(
          {
            error: 'Profile reset metadata update matched 0 rows.',
            message: 'Profile reset metadata update matched 0 rows.',
            code: 'NO_ROWS_UPDATED',
            step: 'reset_profile_rls',
          },
          403
        );
      }

      await adminClient.from('audit_logs').insert({
        maktab_id: existing?.maktab_id ?? null,
        actor_id: callerProfile.id,
        action: 'ADMIN_PASSWORD_RESET',
        entity_type: 'profile',
        entity_id: body.profileId,
      });
      return jsonResponse({ ok: true });
    }

    if (body.action === 'set_status') {
      if (!body.profileId || (body.status !== 'active' && body.status !== 'suspended')) {
        return jsonResponse(
          { error: 'profileId and status (active|suspended) are required.', step: 'status_validate' },
          400
        );
      }
      const isActive = body.status === 'active';
      const { data: statusRows, error: stErr } = await callerClient
        .from('profiles')
        .update({
          status: body.status,
          is_active: isActive,
          updated_at: new Date().toISOString(),
        })
        .eq('id', body.profileId)
        .select('id');
      if (stErr) {
        return pgError(400, 'set_status_profile', stErr);
      }
      if (!statusRows || statusRows.length === 0) {
        return jsonResponse(
          {
            error: 'Profile status update matched 0 rows.',
            message: 'Profile status update matched 0 rows.',
            code: 'NO_ROWS_UPDATED',
            step: 'set_status_rls',
          },
          403
        );
      }
      await adminClient.from('audit_logs').insert({
        actor_id: callerProfile.id,
        action: 'ADMIN_ACCOUNT_STATUS_CHANGED',
        entity_type: 'profile',
        entity_id: body.profileId,
        details: { status: body.status },
      });
      return jsonResponse({ ok: true });
    }

    return jsonResponse({ error: `Unknown action: ${body.action}`, step: 'dispatch' }, 400);
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Unexpected server error.', step: 'unhandled' },
      500
    );
  }
});
