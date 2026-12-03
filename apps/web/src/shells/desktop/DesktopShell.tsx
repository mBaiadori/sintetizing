import type { ReactNode } from 'react';
import { NavigationRail, type NavigationRailProps } from '../../components/NavigationRail.js';
import './desktop-shell.css';

export interface DesktopShellProps {
  readonly navigation: NavigationRailProps;
  readonly children: ReactNode;
}

export function DesktopShell({ navigation, children }: DesktopShellProps) {
  return (
    <div className="app-shell app-shell--desktop">
      <NavigationRail {...navigation} />
      {children}
    </div>
  );
}

export default DesktopShell;
