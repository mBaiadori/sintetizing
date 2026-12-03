import type { ReactNode } from 'react';
import { MobileBottomNav, type MobileBottomNavProps } from '../../components/MobileBottomNav.js';
import './mobile-shell.css';

export interface MobileShellProps {
  readonly navigation: MobileBottomNavProps;
  readonly children: ReactNode;
}

export function MobileShell({ navigation, children }: MobileShellProps) {
  return (
    <div className="app-shell app-shell--mobile">
      {children}
      <MobileBottomNav {...navigation} />
    </div>
  );
}

export default MobileShell;
