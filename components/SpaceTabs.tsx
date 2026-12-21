import Link from 'next/link';

export type SpaceTabKey = 'overview' | 'expenses' | 'calendar' | 'notes' | 'files';

export function SpaceTabs({
  spaceId,
  active,
}: {
  spaceId: string;
  active: SpaceTabKey;
}) {
  const tabs: { key: SpaceTabKey; label: string; href: string }[] = [
    { key: 'overview', label: 'Overview', href: `/spaces/${spaceId}` },
    { key: 'expenses', label: 'Expenses', href: `/spaces/${spaceId}/expenses` },
    { key: 'calendar', label: 'Calendar', href: `/spaces/${spaceId}/calendar` },
    { key: 'notes', label: 'Notes', href: `/spaces/${spaceId}/notes` },
    { key: 'files', label: 'Files', href: `/spaces/${spaceId}/files` },
  ];

  return (
    <div role="tablist" aria-label="Space sections" className="stitch-tabs">
      {tabs.map(tab => {
        const isActive = tab.key === active;
        return (
          <Link
            key={tab.key}
            role="tab"
            href={tab.href}
            aria-selected={isActive}
            className={`stitch-tab${isActive ? ' active' : ''}`}
          >
            {tab.label}
          </Link>
        );
      })}
    </div>
  );
}
