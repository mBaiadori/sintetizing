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
  if (name === 'pick' || name === 'pick_off') {
    const starPath =
      'M12 .4c.58 0 1.1.33 1.36.84l2.68 5.42c.22.45.65.77 1.15.84l5.98.87c1.33.19 1.86 1.83.9 2.77l-4.33 4.22c-.36.36-.53.87-.44 1.38l1.02 5.96c.23 1.33-1.17 2.35-2.36 1.72l-5.35-2.81a1.55 1.55 0 0 0-1.42 0l-5.35 2.81c-1.19.63-2.59-.39-2.36-1.72l1.02-5.96c.09-.51-.08-1.02-.44-1.38L.93 11.14c-.96-.94-.43-2.58.9-2.77l5.98-.87c.5-.07.93-.39 1.15-.84L10.64 1.24c.26-.51.78-.84 1.36-.84z';
    const checkPath = 'M9.4 13.0l1.85 1.85 3.65-3.65';
    return (
      <svg
        viewBox="-2 -2 28 28"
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
        strokeWidth={1.85}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {filled ? (
          <>
            <defs>
              <mask id="pick-star-mask">
                <rect x="-2" y="-2" width="28" height="28" fill="white" />
                <path
                  d={checkPath}
                  stroke="black"
                  strokeWidth={3.1}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
              </mask>
            </defs>
            <path d={starPath} fill="currentColor" stroke="none" mask="url(#pick-star-mask)" />
          </>
        ) : (
          <>
            <path d={starPath} />
            <path d={checkPath} strokeWidth={2.7} />
          </>
        )}
        {name === 'pick_off' && (
          <path d="M2 2L22 22" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" />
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
