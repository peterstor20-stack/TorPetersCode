import React, { useEffect, useState } from 'react';
import {
  Plus,
  Copy,
  CheckCircle2,
  Clock,
  FolderKanban,
  Layers,
  ListChecks,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';

interface ProjectsViewProps {
  workspaceId: number;
  members: { userId: number; displayName: string; role: string }[];
  datasets: { id: number; name: string }[];
  onOpenDataset: (datasetId: number) => void;
}

export function ProjectsView({
  workspaceId,
  members,
  datasets,
  onOpenDataset,
}: ProjectsViewProps) {
  const [projects, setProjects] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [deadline, setDeadline] = useState('2027-01-31');
  const [targetRecords, setTargetRecords] = useState(50);

  const [taskModalProjectId, setTaskModalProjectId] = useState<number | null>(null);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskAssigneeId, setTaskAssigneeId] = useState<number | ''>('');
  const [taskDatasetId, setTaskDatasetId] = useState<number | ''>('');
  const [taskDueDate, setTaskDueDate] = useState('2026-12-30');

  const loadProjects = async () => {
    setLoading(true);
    try {
      const res = await authFetch(`/api/projects?workspaceId=${workspaceId}`);
      const json = await res.json();
      setProjects(json.projects || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProjects();
  }, [workspaceId]);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/projects', {
      method: 'POST',
      body: JSON.stringify({ workspaceId, name, description, deadline, targetRecords }),
    });
    if (res.ok) {
      setName('');
      setDescription('');
      setShowCreate(false);
      await loadProjects();
    }
  };

  const handleDuplicate = async (projectId: number) => {
    const res = await authFetch(`/api/projects/${projectId}/duplicate`, { method: 'POST' });
    if (res.ok) await loadProjects();
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskModalProjectId) return;
    const res = await authFetch('/api/tasks', {
      method: 'POST',
      body: JSON.stringify({
        projectId: taskModalProjectId,
        datasetId: taskDatasetId || null,
        title: taskTitle,
        assigneeId: taskAssigneeId || null,
        dueDate: taskDueDate,
        targetCount: 10,
      }),
    });
    if (res.ok) {
      setTaskModalProjectId(null);
      setTaskTitle('');
      await loadProjects();
    }
  };

  const handleTaskStatus = async (taskId: number, status: string) => {
    await authFetch(`/api/tasks/${taskId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await loadProjects();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            My Projects & Collection Tasks
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Track milestones, contributor targets, pending reviews, and project timelines
          </p>
        </div>
        <button
          onClick={() => setShowCreate(!showCreate)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          New Project
        </button>
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreateProject}
          className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 grid grid-cols-1 md:grid-cols-2 gap-4"
        >
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Project Name
            </label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Q1 Regional Field Survey"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Target Records
              </label>
              <input
                type="number"
                min={1}
                value={targetRecords}
                onChange={(e) => setTargetRecords(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Deadline
              </label>
              <input
                type="date"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
            </div>
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Description
            </label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Objectives, scope, and validation criteria..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div className="md:col-span-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white"
            >
              Create Project
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="h-48 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
      ) : projects.length === 0 ? (
        <div className="p-10 text-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <FolderKanban className="w-8 h-8 text-slate-400 mx-auto mb-2" />
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">No projects yet</p>
          <p className="text-xs text-slate-500 mt-1">Create a project to organize datasets and assign team tasks.</p>
        </div>
      ) : (
        <div className="space-y-5">
          {projects.map((proj) => (
            <div
              key={proj.id}
              className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1 max-w-2xl">
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="capitalize font-medium text-emerald-600 dark:text-emerald-400">
                      {proj.status}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      Deadline {proj.deadline || 'Open'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      Quality {proj.qualityScore}%
                    </span>
                  </div>
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                    {proj.name}
                  </h2>
                  {proj.description && (
                    <p className="text-sm text-slate-600 dark:text-slate-400">{proj.description}</p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setTaskModalProjectId(proj.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <ListChecks className="w-3.5 h-3.5" />
                    Assign Task
                  </button>
                  <button
                    onClick={() => handleDuplicate(proj.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Duplicate
                  </button>
                </div>
              </div>

              {/* Progress + Metrics Row */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-3 border-y border-slate-100 dark:border-slate-800 text-xs">
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Records Collected</span>
                  <p className="text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                    {proj.totalRecords} / {proj.targetRecords}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Completion</span>
                  <p className="text-base font-semibold font-mono tabular-nums text-blue-600 dark:text-blue-400 mt-0.5">
                    {proj.completionPct}%
                  </p>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Pending Reviews</span>
                  <p className="text-base font-semibold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-0.5">
                    {proj.pendingReviews}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Active Contributors</span>
                  <p className="text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                    {proj.activeContributors}
                  </p>
                </div>
              </div>

              <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-600 rounded-full transition-all"
                  style={{ width: `${proj.completionPct}%` }}
                />
              </div>

              {/* Associated Datasets & Tasks */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-1">
                <div>
                  <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                    Associated Datasets
                  </h3>
                  {proj.datasets?.length === 0 ? (
                    <p className="text-xs text-slate-400">No datasets linked yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {proj.datasets.map((ds: any) => (
                        <button
                          key={ds.id}
                          onClick={() => onOpenDataset(ds.id)}
                          className="w-full py-2 flex items-center justify-between text-left hover:text-blue-600 dark:hover:text-blue-400 text-xs"
                        >
                          <span className="font-medium">{ds.name}</span>
                          <span className="font-mono text-slate-400">Quality {ds.qualityScore}%</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                    Assigned Tasks
                  </h3>
                  {proj.tasks?.length === 0 ? (
                    <p className="text-xs text-slate-400">No collection tasks assigned.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {proj.tasks.map((t: any) => {
                        const assignee = members.find((m) => m.userId === t.assigneeId);
                        return (
                          <div
                            key={t.id}
                            className="py-2 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-medium text-slate-800 dark:text-slate-200 truncate">
                                {t.title}
                              </p>
                              <p className="text-slate-500 dark:text-slate-400">
                                {assignee ? assignee.displayName : 'Unassigned'} · Due{' '}
                                <span className="font-mono">{t.dueDate || 'TBD'}</span>
                              </p>
                            </div>
                            <select
                              value={t.status}
                              onChange={(e) => handleTaskStatus(t.id, e.target.value)}
                              className="px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 shrink-0"
                            >
                              <option value="todo">To Do</option>
                              <option value="in_progress">In Progress</option>
                              <option value="review">In Review</option>
                              <option value="done">Done</option>
                            </select>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {taskModalProjectId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={handleCreateTask}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Assign Data Collection Task
            </h3>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Task Title
              </label>
              <input
                required
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                placeholder="Verify 15 December regional entries"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Assign To
              </label>
              <select
                value={taskAssigneeId}
                onChange={(e) => setTaskAssigneeId(e.target.value ? Number(e.target.value) : '')}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">Select team member</option>
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.displayName} ({m.role})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Target Dataset
                </label>
                <select
                  value={taskDatasetId}
                  onChange={(e) => setTaskDatasetId(e.target.value ? Number(e.target.value) : '')}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">Optional</option>
                  {datasets.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Due Date
                </label>
                <input
                  type="date"
                  value={taskDueDate}
                  onChange={(e) => setTaskDueDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTaskModalProjectId(null)}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white"
              >
                Assign Task
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export function WorkspacesView({
  workspaces,
  activeWorkspaceId,
  onSelectWorkspace,
  onRefreshWorkspaces,
}: {
  workspaces: any[];
  activeWorkspaceId: number;
  onSelectWorkspace: (wsId: number) => void;
  onRefreshWorkspaces: () => Promise<void>;
}) {
  const [showNew, setShowNew] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [templateType, setTemplateType] = useState('general');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/workspaces', {
      method: 'POST',
      body: JSON.stringify({ name, description, templateType }),
    });
    if (res.ok) {
      const json = await res.json();
      setShowNew(false);
      setName('');
      setDescription('');
      await onRefreshWorkspaces();
      if (json.workspace?.id) onSelectWorkspace(json.workspace.id);
    }
  };

  const handleDuplicate = async (wsId: number) => {
    const res = await authFetch(`/api/workspaces/${wsId}/duplicate`, { method: 'POST' });
    if (res.ok) {
      await onRefreshWorkspaces();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Collaborative Workspaces
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Organize teams, schemas, and permissions across departments or research programs
          </p>
        </div>
        <button
          onClick={() => setShowNew(!showNew)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Create Workspace
        </button>
      </div>

      {showNew && (
        <form
          onSubmit={handleCreate}
          className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 grid grid-cols-1 md:grid-cols-3 gap-4"
        >
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Workspace Name
            </label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Supply Chain Analytics"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Workspace Template
            </label>
            <select
              value={templateType}
              onChange={(e) => setTemplateType(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="general">General Collaborative Data</option>
              <option value="retail_operations">Retail & Branch Operations</option>
              <option value="clinical_research">Clinical & Field Research</option>
              <option value="financial_audit">Financial & Compliance Audit</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Description
            </label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Team purpose and data governance scope..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div className="md:col-span-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNew(false)}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700"
            >
              Cancel
            </button>
            <button type="submit" className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white">
              Create Workspace
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {workspaces.map((ws) => {
          const isCurrent = ws.id === activeWorkspaceId;
          return (
            <div
              key={ws.id}
              className={`p-5 rounded-xl border bg-white dark:bg-slate-900 flex flex-col justify-between gap-4 ${
                isCurrent
                  ? 'border-blue-600 dark:border-blue-500'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="capitalize">{ws.templateType.replace('_', ' ')}</span>
                  <span className="font-medium text-slate-700 dark:text-slate-300">{ws.role}</span>
                </div>
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Layers className="w-4 h-4 text-blue-600 shrink-0" />
                  {ws.name}
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {ws.description || 'Collaborative workspace'}
                </p>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {ws.projectCount ?? 0} projects · {ws.datasetCount ?? 0} datasets · {ws.memberCount ?? 1} members
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleDuplicate(ws.id)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                    title="Duplicate workspace schema"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => onSelectWorkspace(ws.id)}
                    className={`px-3 py-1.5 rounded-lg font-medium whitespace-nowrap shrink-0 ${
                      isCurrent
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                        : 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                    }`}
                  >
                    {isCurrent ? (
                      <span className="inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Active
                      </span>
                    ) : (
                      'Switch Workspace'
                    )}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
