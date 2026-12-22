import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getConfig } from '@/lib/supabase/config';
import { isUUID } from '@/lib/spaces';
import { PersonalSessionBoundary } from '@/components/PersonalSessionBoundary';

// Route-wide boundary, including room pages that do not call requireSpace.
export default async function RoomLayout({ children, params }: {
  children: ReactNode; params: Promise<{ spaceId: string }>;
}) {
  const { spaceId } = await params;
  if (!getConfig() || !isUUID(spaceId)) return children;
  const client = await createClient();
  const { data: space } = await client.from('spaces').select('kind').eq('id', spaceId).maybeSingle();
  if (space?.kind !== 'personal') return children;
  const { data, error } = await client.rpc('get_personal_unlock_deadline', { p_space_id: spaceId });
  if (error) redirect('/personal/unlock');
  return <PersonalSessionBoundary spaceId={spaceId} deadline={typeof data === 'string' ? data : null}>{children}</PersonalSessionBoundary>;
}
