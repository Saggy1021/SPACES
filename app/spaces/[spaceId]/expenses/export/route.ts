import { NextResponse, type NextRequest } from 'next/server';
import { loadSessionAndSpaces } from '@/lib/data';
import { loadSpaceExpensesData } from '@/lib/expenses-data';
import { buildExpensesCsv } from '@/lib/expenses';
import { isUUID } from '@/lib/spaces';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ spaceId: string }> }
) {
  const { spaceId } = await params;
  if (!isUUID(spaceId)) {
    return new NextResponse('Invalid space.', { status: 400 });
  }
  const session = await loadSessionAndSpaces();
  if (session.status !== 'authenticated') {
    return new NextResponse('Unauthorized', { status: 401 });
  }
  const space = session.spaces.find(s => s.id === spaceId);
  if (!space) {
    return new NextResponse('Space unavailable', { status: 404 });
  }

  const { expenses, members } = await loadSpaceExpensesData(space.id);
  const labelMap = new Map(members.map(m => [m.user_id, m.label]));
  const csv = buildExpensesCsv(expenses, id => labelMap.get(id) || 'Member');
  const safeName = space.name.replace(/[^a-zA-Z0-9_-]+/g, '-').toLowerCase() || 'space';

  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="spaces-${safeName}-expenses.csv"`,
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
