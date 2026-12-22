import express, { Router } from 'express';
import { ChatNotFoundError, isChatId, parseProjectId, type ChatStore } from '../chats.js';
import { HttpError } from '../errors.js';
import { MAX_UPLOAD_BYTES } from '../knowledge/extract.js';
import type { ProjectUploads } from '../knowledge/projectUpload.js';
import { isPlainObject } from '../presets.js';
import { PROJECT_TEMPLATES } from '../projectTemplates.js';
import { parseProjectInput, type Project, type ProjectStore } from '../projects.js';

const BODY_LIMIT = '1mb';
const DEFAULT_PAGE = 50;
const MAX_PAGE = 200;

export interface ProjectsRouterDeps {
  projects: ProjectStore;
  chats: ChatStore;
  uploads: ProjectUploads;
}

function idParam(value: unknown, what: string): string {
  if (!isChatId(value)) throw new HttpError(400, `${what} id must be a UUID`);
  return value;
}

function pageNumber(raw: unknown, fallback: number, max: number): number {
  return typeof raw === 'string' && Number.isInteger(Number(raw)) && Number(raw) >= 0 ? Math.min(Number(raw), max) : fallback;
}

/** A chat that was deleted while the project was changing is not an error. */
async function ignoreMissing(work: Promise<unknown>): Promise<void> {
  try {
    await work;
  } catch (error) {
    if (!(error instanceof ChatNotFoundError)) throw error;
  }
}

/**
 * Project routes under /agent. The file upload route comes first: its body is raw bytes, so no JSON parser may read it.
 * Chat routes of the Chat page use /admin/chats. This router adds the project part.
 */
export function createProjectsRouter({ projects, chats, uploads }: ProjectsRouterDeps): Router {
  const router = Router();
  const json = express.json({ limit: BODY_LIMIT });
  const withCount = (project: Project): Project & { chatCount: number } => ({ ...project, chatCount: chats.idsInProject(project.id).length });

  router.post('/projects/:id/files', express.raw({ type: () => true, limit: MAX_UPLOAD_BYTES }), async (req, res) => {
    const filename = typeof req.query.filename === 'string' ? req.query.filename : '';
    res.status(201).json(await uploads.upload(idParam(req.params.id, 'Project'), filename, Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)));
  });

  router.get('/project-templates', (_req, res) => {
    res.json(PROJECT_TEMPLATES);
  });

  router.get('/projects', (_req, res) => {
    res.json(projects.list().map(withCount));
  });

  router.post('/projects', json, async (req, res) => {
    res.status(201).json(withCount(await projects.create(parseProjectInput(req.body))));
  });

  router.get('/projects/:id', (req, res) => {
    res.json(withCount(projects.get(idParam(req.params.id, 'Project'))));
  });

  router.put('/projects/:id', json, async (req, res) => {
    res.json(withCount(await projects.update(idParam(req.params.id, 'Project'), parseProjectInput(req.body))));
  });

  router.get('/projects/:id/chats', async (req, res) => {
    const id = projects.get(idParam(req.params.id, 'Project')).id;
    const query = typeof req.query.q === 'string' ? req.query.q : '';
    res.json(await chats.list(query, pageNumber(req.query.limit, DEFAULT_PAGE, MAX_PAGE), pageNumber(req.query.offset, 0, Number.MAX_SAFE_INTEGER), id, (projectId) => projects.find(projectId) !== null));
  });

  // The caller must choose what happens to the chats. A chat is never deleted without that choice.
  router.delete('/projects/:id', async (req, res) => {
    const id = projects.get(idParam(req.params.id, 'Project')).id;
    const choice = req.query.chats;
    if (choice !== undefined && choice !== 'delete' && choice !== 'move') throw new HttpError(400, '"chats" must be "delete" or "move"');
    const chatIds = chats.idsInProject(id);
    if (chatIds.length > 0 && choice === undefined) {
      throw new HttpError(409, `This project has ${chatIds.length} chat(s). Add ?chats=move to keep them outside the project, or ?chats=delete to delete them.`);
    }
    if (choice === 'delete') await Promise.all(chatIds.map((chatId) => ignoreMissing(chats.remove(chatId))));
    else await Promise.all(chatIds.map((chatId) => ignoreMissing(chats.setProject(chatId, null))));
    await uploads.removeProjectData(id);
    await projects.remove(id);
    res.json(choice === 'delete' ? { deletedChats: chatIds.length, movedChats: 0 } : { deletedChats: 0, movedChats: chatIds.length });
  });

  router.put('/sessions/:id/project', json, async (req, res) => {
    const chatId = idParam(req.params.id, 'Session');
    const body = isPlainObject(req.body) ? req.body : {};
    if (body.project_id === undefined) throw new HttpError(400, 'Send "project_id": a project id, or null to take the chat out of its project');
    const target = body.project_id === null ? null : (parseProjectId(body.project_id) ?? null);
    if (target !== null) projects.get(target);
    await chats.setProject(chatId, target);
    res.json({ id: chatId, projectId: target });
  });

  return router;
}
