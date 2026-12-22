'use server';

import { cookies } from 'next/headers';
import { UNLOCK_COOKIE } from '@/lib/personal-access';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { getAppOrigin } from '@/lib/supabase/config';
import { COLORS, CURRENCIES, isUUID, parseBudget } from '@/lib/spaces';

export type ActionState = { error: string };
const field = (form: FormData, name: string) => String(form.get(name) ?? '').trim();

export async function signIn() {
  let target: string | undefined;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: getAppOrigin() + '/auth/callback', queryParams: { prompt: 'select_account' } },
    });
    if (!error) target = data.url;
  } catch { /* no sensitive details exposed */ }
  redirect(target || '/?error=sign-in');
}

export async function signOut() {
  const client = await createClient();
  const { error } = await client.auth.signOut({ scope: 'local' });
  if (error) redirect('/account?error=sign-out');
  (await cookies()).delete(UNLOCK_COOKIE);
  revalidatePath('/');
  redirect('/');
}

export async function saveSpace(_previous: ActionState, form: FormData): Promise<ActionState> {
  const id = field(form, 'id');
  const name = field(form, 'name');
  const icon = field(form, 'icon');
  const color = field(form, 'color');
  const currency = field(form, 'currency');
  const budget = parseBudget(field(form, 'budget'));
  if (id && !isUUID(id)) return { error: 'Invalid space.' };
  if (!name || [...name].length > 40) return { error: 'Enter a name up to 40 characters.' };
  if (!icon || [...icon].length > 32) return { error: 'Choose a short icon.' };
  if (!(COLORS as readonly string[]).includes(color)) return { error: 'Choose a colour.' };
  if (!(CURRENCIES as readonly string[]).includes(currency)) return { error: 'Choose a currency.' };
  if (budget === null) return { error: 'Enter a non-negative budget with up to two decimal places.' };
  let result = id;
  try {
    const client = await createClient();
    const { data: { user }, error: authError } = await client.auth.getUser();
    if (authError || !user) return { error: 'Your session expired. Sign in again.' };
    const args = { p_name: name, p_icon: icon, p_color: color, p_currency: currency, p_budget_minor: budget };
    const response = id
      ? await client.rpc('update_space', { p_id: id, ...args })
      : await client.rpc('create_space', args);
    if (response.error) return { error: response.error.code === '42501' ? 'You do not have permission to change this space.' : 'Could not save. Check the database setup and try again.' };
    if (!id) result = String(response.data);
  } catch {
    return { error: 'Could not connect. Check your internet and try again.' };
  }
  revalidatePath('/');
  revalidatePath('/spaces/' + encodeURIComponent(result));
  redirect('/spaces/' + encodeURIComponent(result));
}
