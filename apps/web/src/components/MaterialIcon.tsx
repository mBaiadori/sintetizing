import { useId } from 'react';

export type MaterialIconName =
  | 'account_balance_wallet'
  | 'account_tree'
  | 'add'
  | 'add_circle'
  | 'arrow_back'
  | 'arrow_downward'
  | 'arrow_upward'
  | 'auto_awesome'
  | 'ballot'
  | 'calendar_today'
  | 'category'
  | 'center_focus_strong'
  | 'chat'
  | 'chat_bubble'
  | 'check'
  | 'check_circle'
  | 'chevron_left'
  | 'chevron_right'
  | 'close'
  | 'cloud_done'
  | 'cloud_off'
  | 'compare_arrows'
  | 'content_copy'
  | 'create_new_folder'
  | 'dataset'
  | 'delete'
  | 'delete_forever'
  | 'description'
  | 'download'
  | 'dynamic_feed'
  | 'edit'
  | 'edit_note'
  | 'error'
  | 'expand_less'
  | 'expand_more'
  | 'filter_list'
  | 'folder_open'
  | 'fork_right'
  | 'forum'
  | 'gavel'
  | 'groups'
  | 'history'
  | 'how_to_vote'
  | 'hub'
  | 'image'
  | 'info'
  | 'inventory_2'
  | 'key'
  | 'leaderboard'
  | 'link'
  | 'list'
  | 'local_fire_department'
  | 'lock'
  | 'logout'
  | 'mail'
  | 'menu'
  | 'menu_open'
  | 'more_vert'
  | 'notifications'
  | 'notifications_active'
  | 'notifications_off'
  | 'open_in_new'
  | 'person'
  | 'person_add'
  | 'person_search'
  | 'pick'
  | 'pick_off'
  | 'picture_as_pdf'
  | 'preview'
  | 'published_with_changes'
  | 'redo'
  | 'refresh'
  | 'remove'
  | 'remove_circle'
  | 'save'
  | 'savings'
  | 'schedule'
  | 'science'
  | 'search'
  | 'search_off'
  | 'send'
  | 'share'
  | 'smart_display'
  | 'sort'
  | 'star'
  | 'sync'
  | 'tag'
  | 'tune'
  | 'undo'
  | 'unfold_less'
  | 'unfold_more'
  | 'upload_file'
  | 'verified_user'
  | 'visibility'
  | 'visibility_off'
  | 'warning'
  | 'workspace_premium';

export interface MaterialIconProps {
  readonly name: MaterialIconName;
  readonly filled?: boolean | undefined;
  readonly className?: string | undefined;
}

export function MaterialIcon({ name, filled = false, className }: MaterialIconProps) {
  const maskId = useId();
  if (name === 'pick' || name === 'pick_off') {
    const starPath =
      'M12 2.1c.48 0 .92.27 1.13.7l2.22 4.5c.18.37.54.63.95.69l4.96.72c1.1.16 1.54 1.52.75 2.3l-3.59 3.5c-.3.29-.44.71-.37 1.13l.85 4.95c.19 1.1-.97 1.95-1.96 1.43l-4.44-2.34a1.28 1.28 0 0 0-1.18 0l-4.44 2.34c-.99.52-2.15-.33-1.96-1.43l.85-4.95c.07-.42-.07-.84-.37-1.13l-3.59-3.5c-.79-.78-.35-2.14.75-2.3l4.96-.72c.41-.06.77-.32.95-.69l2.22-4.5c.21-.43.65-.7 1.13-.7z';
    const checkPath = 'M8.6 12.6l2.2 2.2 4.6-4.6';
    return (
      <svg
        viewBox="0 0 24 24"
        width="1em"
        height="1em"
        className={
          className
            ? `inline-block shrink-0 pick-icon ${className}`
            : 'inline-block shrink-0 pick-icon'
        }
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {filled ? (
          <>
            <defs>
              <mask id={maskId}>
                <rect x="0" y="0" width="24" height="24" fill="white" />
                <path
                  d={checkPath}
                  stroke="black"
                  strokeWidth={2.4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
              </mask>
            </defs>
            <path d={starPath} fill="currentColor" stroke="none" mask={`url(#${maskId})`} />
          </>
        ) : (
          <>
            <path d={starPath} />
            <path d={checkPath} strokeWidth={2} />
          </>
        )}
        {name === 'pick_off' && (
          <path d="M3 3L21 21" stroke="currentColor" strokeWidth={2} strokeLinecap="round" />
        )}
      </svg>
    );
  }

  const resolvedClassName = [
    'material-symbols-rounded',
    filled ? 'material-symbols-rounded--filled' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <span className={resolvedClassName} aria-hidden="true">
      {name}
    </span>
  );
}
