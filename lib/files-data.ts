import 'server-only';
import { createClient } from './supabase/server';
import type { FileRow } from './files';

export type DriveStatus = {
  connected: boolean;
  ownerIsCaller: boolean;
  accountEmail: string;
  migrationMissing: boolean;
};

export async function loadSpaceFilesData(spaceId: string): Promise<{
  files: FileRow[];
  drive: DriveStatus;
  migrationMissing: boolean;
}> {
  const client = await createClient();
  const [filesRes, statusRes] = await Promise.all([
    client.from('files').select('*').eq('space_id', spaceId).order('created_at', { ascending: false }),
    client.rpc('get_space_drive_status', { p_space_id: spaceId }),
  ]);

  if (filesRes.error || statusRes.error) {
    const code = filesRes.error?.code || statusRes.error?.code || '';
    const msg = filesRes.error?.message || statusRes.error?.message || '';
    const missing = code === '42P01' || code === 'PGRST205' || code === '42883' || /does not exist/i.test(msg);
    return {
      files: [],
      drive: { connected: false, ownerIsCaller: false, accountEmail: '', migrationMissing: missing },
      migrationMissing: missing,
    };
  }

  const row = (statusRes.data as { connected: boolean; owner_is_caller: boolean; account_email: string }[])?.[0];
  return {
    files: ((filesRes.data || []) as FileRow[]).map(f => ({ ...f, size_bytes: Number(f.size_bytes) })),
    drive: {
      connected: Boolean(row?.connected),
      ownerIsCaller: Boolean(row?.owner_is_caller),
      accountEmail: row?.account_email || '',
      migrationMissing: false,
    },
    migrationMissing: false,
  };
}
