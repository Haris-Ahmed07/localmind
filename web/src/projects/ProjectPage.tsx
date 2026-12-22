import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useModels } from '../chat/useModels.js';
import type { ChatChoice, Project } from '../lib/projectApi.js';
import { PageHeader } from '../shell/PageHeader.js';
import { Button, Card, CardBody, CardHeader, CardHeading, EmptyState, Skeleton } from '../ui/index.js';
import { DeleteProjectDialog } from './DeleteProjectDialog.js';
import { ProjectChats } from './ProjectChats.js';
import { ProjectFiles } from './ProjectFiles.js';
import { ProjectForm } from './ProjectForm.js';
import type { ProjectsState } from './useProjects.js';

interface Props {
  /** Null shows the form for a new project. */
  projectId: string | null;
  projects: ProjectsState;
  sidebarOpen: boolean;
  onOpenSidebar: () => void;
  onSaved: (project: Project) => void;
  onDeleted: (project: Project, choice: ChatChoice) => void;
  onNewChat: (projectId: string) => void;
  onOpenChat: (id: string) => void;
}

/** One project: its role, defaults, files and chats. */
export function ProjectPage({ projectId, projects, sidebarOpen, onOpenSidebar, onSaved, onDeleted, onNewChat, onOpenChat }: Props) {
  const { models } = useModels();
  const [deleting, setDeleting] = useState<Project | null>(null);
  const project = projectId === null ? null : (projects.items.find((item) => item.id === projectId) ?? null);
  const header = { sidebarOpen, onOpenSidebar };

  if (projectId === null) {
    return (
      <>
        <PageHeader title="New project" description="A project gives your chats a role, like a doctor or a teacher." {...header} />
        <div className="mx-auto w-full max-w-3xl px-4 pb-16 md:px-8">
          <ProjectForm key="new" project={null} models={models} onSaved={onSaved} />
        </div>
      </>
    );
  }

  if (project === null) {
    return (
      <>
        <PageHeader title="Project" description="" {...header} />
        <div className="mx-auto w-full max-w-3xl px-4 pb-16 md:px-8">
          {projects.loaded ? <EmptyState title="This project does not exist" text="It may have been deleted. Pick another project in the sidebar." /> : <Skeleton className="h-40 w-full" />}
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={project.name}
        description={project.description || 'Every chat in this project uses its role.'}
        action={<Button variant="primary" onClick={() => onNewChat(project.id)}><Plus size={15} aria-hidden="true" />New chat in project</Button>}
        {...header}
      />
      <div className="mx-auto grid w-full max-w-[1200px] gap-6 px-4 pb-16 md:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:items-start">
        <ProjectForm key={project.id} project={project} models={models} onSaved={onSaved} />
        <div className="flex min-w-0 flex-col gap-6">
          <ProjectChats project={project} onNewChat={() => onNewChat(project.id)} onOpenChat={onOpenChat} />
          <ProjectFiles project={project} onChanged={projects.reload} />
          <Card>
            <CardHeader><CardHeading title="Delete project" description="You choose what happens to its chats. Nothing is deleted before that." /></CardHeader>
            <CardBody>
              <Button variant="danger" onClick={() => setDeleting(project)}><Trash2 size={15} aria-hidden="true" />Delete project…</Button>
            </CardBody>
          </Card>
        </div>
      </div>
      <DeleteProjectDialog project={deleting} onOpenChange={(open) => { if (!open) setDeleting(null); }} onDeleted={onDeleted} />
    </>
  );
}
