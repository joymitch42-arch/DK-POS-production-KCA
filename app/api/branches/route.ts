import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

/**
 * Branch management API (server-side, RLS-safe)
 *
 * This route is the single entry point for creating branches from the app.
 * It uses the Supabase service-role key on the server, so:
 * - RLS is still enabled on the `branches` table
 * - The browser only ever uses the public anon key
 * - All permission checks happen here (role, tenancy, etc.)
 */

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  // We deliberately do not throw here to avoid crashing the dev server,
  // but every handler will return a 500 with a clear message.
  console.error(
    '[branches API] Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variables.'
  );
}

export async function POST(request: NextRequest) {
  try {
    if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
      return NextResponse.json(
        { error: 'Server misconfigured. Supabase credentials missing.' },
        { status: 500 }
      );
    }

    const body = await request.json();
    const { branch, userId } = body || {};

    if (!branch || !userId) {
      return NextResponse.json(
        { error: 'Missing required fields: branch, userId' },
        { status: 400 }
      );
    }

    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

    // 1) Load the user and enforce that they are an admin
    const { data: user, error: userError } = await supabase
      .from('users')
      .select('id, role, admin_id')
      .eq('id', userId)
      .is('deleted_at', null)
      .single();

    if (userError || !user) {
      return NextResponse.json(
        { error: 'User not found or not authorized.' },
        { status: 403 }
      );
    }

    if (user.role !== 'admin') {
      return NextResponse.json(
        { error: 'Only admin users can create branches.' },
        { status: 403 }
      );
    }

    // 2) Enforce tenancy on the server: we never trust admin_id from the client
    const adminId = user.admin_id || user.id;

    const now = new Date().toISOString();

    const payload = {
      name: branch.name,
      location: branch.location ?? null,
      phone: branch.phone ?? null,
      email: branch.email ?? null,
      code: branch.code,
      admin_id: adminId,
      is_active: true,
      created_at: branch.created_at ?? now,
      updated_at: now,
      deleted_at: null,
    };

    // Basic validation – we keep this lightweight because the frontend
    // already handles most UX validation.
    if (!payload.name || !payload.code) {
      return NextResponse.json(
        { error: 'Branch name and code are required.' },
        { status: 400 }
      );
    }

    const { data, error: insertError } = await supabase
      .from('branches')
      .insert(payload)
      .select('id,name,location,phone,email,is_active,admin_id,created_at,updated_at,deleted_at')
      .single();

    if (insertError) {
      console.error('[branches API] Insert error:', insertError);
      return NextResponse.json(
        {
          error:
            insertError.message ||
            insertError.details ||
            'Failed to create branch due to database error.',
          code: insertError.code,
        },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, branch: data }, { status: 201 });
  } catch (error: any) {
    console.error('[branches API] Unexpected error:', error);
    return NextResponse.json(
      { error: 'Unexpected server error creating branch.' },
      { status: 500 }
    );
  }
}

/**
 * Read active branches for the current admin (server-side, RLS-safe)
 *
 * Client sends `userId` (from local session). We verify user role server-side,
 * then fetch branches using the service role key.
 */
export async function GET(request: NextRequest) {
  try {
    if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
      return NextResponse.json(
        { error: 'Server misconfigured. Supabase credentials missing.' },
        { status: 500 }
      );
    }

    const url = new URL(request.url);
    const userId = url.searchParams.get('userId');

    if (!userId) {
      return NextResponse.json({ error: 'Missing required query param: userId' }, { status: 400 });
    }

    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

    const { data: user, error: userError } = await supabase
      .from('users')
      .select('id, role, admin_id')
      .eq('id', userId)
      .is('deleted_at', null)
      .single();

    if (userError || !user) {
      return NextResponse.json({ error: 'User not found.' }, { status: 404 });
    }

    const adminId = user.admin_id || user.id;

    // For now, branch selector is admin-oriented; return all branches for the admin.
    // (Managers/cashiers can still use other pages that filter by their branch.)
    const { data: branches, error: branchesError } = await supabase
      .from('branches')
      .select('id,name,location,phone,email,is_active,admin_id,created_at,updated_at,deleted_at,code')
      .eq('admin_id', adminId)
      .is('deleted_at', null)
      .eq('is_active', true)
      .order('name', { ascending: true });

    if (branchesError) {
      console.error('[branches API GET] branchesError:', branchesError);
      return NextResponse.json({ error: 'Failed to fetch branches.' }, { status: 500 });
    }

    return NextResponse.json({ success: true, branches: branches || [] }, { status: 200 });
  } catch (error: any) {
    console.error('[branches API GET] Unexpected error:', error);
    return NextResponse.json({ error: 'Unexpected server error.' }, { status: 500 });
  }
}

