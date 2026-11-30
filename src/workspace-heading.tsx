import type { ReactNode } from 'react';

export function WorkspaceHeading({ title, description, children }: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return <header className="workspace-heading">
    <div>
      <h1>{title}</h1>
      {description ? <p>{description}</p> : null}
    </div>
    {children ? <div className="actions workspace-heading-actions">{children}</div> : null}
  </header>;
}
