import { describe, expect, it } from 'vitest';
import type { Project, ProjectTemplate } from './projectApi.js';
import { applyTemplate, countTone, EMPTY_FORM, formFromProject, formToInput, isDirty } from './projectForm.js';

const project: Project = {
  id: 'p', name: 'Doctor', icon: 'Stethoscope', description: 'd', systemPrompt: 'Role', model: 'qwen3:4b', think: false,
  options: { temperature: 0.2, num_ctx: 8192 }, memoryScope: 'project', createdAt: 'a', updatedAt: 'b', chatCount: 2,
};
const template: ProjectTemplate = { id: 't', name: 'Teacher', icon: 'GraduationCap', description: 'Explains.', systemPrompt: 'You teach.' };

describe('project form', () => {
  it('round trips a project through the form', () => {
    const result = formToInput(formFromProject(project));
    expect(result).toEqual({
      ok: true,
      input: { name: 'Doctor', icon: 'Stethoscope', description: 'd', systemPrompt: 'Role', memoryScope: 'project', model: 'qwen3:4b', think: false, options: { temperature: 0.2, num_ctx: 8192 } },
    });
  });

  it('leaves out the defaults that the user did not set', () => {
    const result = formToInput({ ...EMPTY_FORM, name: ' A ', icon: ' ' });
    expect(result).toEqual({ ok: true, input: { name: 'A', icon: 'Folder', description: '', systemPrompt: '', memoryScope: 'global' } });
  });

  it('maps the thinking choice to true, false or nothing', () => {
    const think = (value: 'default' | 'on' | 'off') => formToInput({ ...EMPTY_FORM, name: 'A', think: value });
    expect(think('on')).toMatchObject({ input: { think: true } });
    expect(think('off')).toMatchObject({ input: { think: false } });
    expect(think('default')).not.toMatchObject({ input: { think: expect.anything() as unknown } });
  });

  it('asks for a name and refuses a prompt that is too long', () => {
    expect(formToInput(EMPTY_FORM)).toMatchObject({ ok: false });
    expect(formToInput({ ...EMPTY_FORM, name: 'A', systemPrompt: 'x'.repeat(20_001) })).toMatchObject({ ok: false });
    expect(formToInput({ ...EMPTY_FORM, name: 'A', systemPrompt: 'x'.repeat(20_000) })).toMatchObject({ ok: true });
  });

  it('applies a template and keeps a name that the user typed', () => {
    expect(applyTemplate(EMPTY_FORM, template)).toMatchObject({ name: 'Teacher', icon: 'GraduationCap', systemPrompt: 'You teach.' });
    expect(applyTemplate({ ...EMPTY_FORM, name: 'Mine' }, template).name).toBe('Mine');
  });

  it('detects a change', () => {
    const form = formFromProject(project);
    expect(isDirty(form, formFromProject(project))).toBe(false);
    expect(isDirty(form, { ...form, systemPrompt: 'Other' })).toBe(true);
  });

  it('colors the character count', () => {
    expect(countTone(100)).toBe('normal');
    expect(countTone(18_000)).toBe('warn');
    expect(countTone(20_001)).toBe('danger');
  });
});
