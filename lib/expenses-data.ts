import 'server-only';
import { createClient } from './supabase/server';
import type { ExpenseRow, ExpenseView, SpaceMemberOption, SplitRow } from './expenses';

export async function loadSpaceExpensesData(spaceId: string): Promise<{
  expenses: ExpenseView[];
  splits: SplitRow[];
  members: SpaceMemberOption[];
  migrationMissing: boolean;
}> {
  const client = await createClient();

  const [expRes, splitRes, memRes] = await Promise.all([
    client
      .from('expenses')
      .select('*')
      .eq('space_id', spaceId)
      .order('spent_on', { ascending: false })
      .order('created_at', { ascending: false }),
    client
      .from('expense_splits')
      .select('*')
      .eq('space_id', spaceId),
    client.rpc('list_space_members', { p_space_id: spaceId }),
  ]);

  if (expRes.error || splitRes.error || memRes.error) {
    const code = expRes.error?.code || splitRes.error?.code || memRes.error?.code || '';
    const msg = expRes.error?.message || splitRes.error?.message || memRes.error?.message || '';
    if (code === '42P01' || code === 'PGRST205' || code === '42883' || /does not exist/i.test(msg)) {
      return { expenses: [], splits: [], members: [], migrationMissing: true };
    }
    return { expenses: [], splits: [], members: [], migrationMissing: false };
  }

  const splits = (splitRes.data || []).map(s => ({
    ...s,
    share_minor: Number(s.share_minor),
  })) as SplitRow[];

  const splitMap = new Map<string, SplitRow[]>();
  for (const s of splits) {
    const list = splitMap.get(s.expense_id) || [];
    list.push(s);
    splitMap.set(s.expense_id, list);
  }

  const expenses: ExpenseView[] = (expRes.data || []).map(e => ({
    ...(e as ExpenseRow),
    amount_minor: Number(e.amount_minor),
    splits: splitMap.get(e.id) || [],
  }));

  const members = (memRes.data || []) as SpaceMemberOption[];
  return { expenses, splits, members, migrationMissing: false };
}
