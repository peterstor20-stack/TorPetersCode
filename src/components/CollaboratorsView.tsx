import React, { useEffect, useState } from 'react';
import { UserPlus, Copy, Check, Award, Radio } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { ALL_ROLES, type RoleName } from '../types/datasphere.ts';

interface CollaboratorsViewProps {
  workspaceId: number;
  currentUserRole: string;
  onlineCollaborators: { uid: string; email: string; displayName: string; activeTab: string }[];
}

export function CollaboratorsView({
  workspaceId,
  currentUserRole,
  onlineCollaborators,
}: CollaboratorsViewProps) {
  const [members, setMembers] = useState<any[]>([]);
  const [invitations, setInvitations] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<RoleName>('Contributor');
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  const canManageUsers =
    currentUserRole === 'Organization Owner' || currentUserRole === 'Administrator';

  const loadCollaborators = async () => {
    setLoading(true);
    try {
      const res = await authFetch(`/api/collaborators?workspaceId=${workspaceId}`);
      const json = await res.json();
      setMembers(json.members || []);
      setInvitations(json.invitations || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCollaborators();
  }, [workspaceId]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteError(null);
    const res = await authFetch('/api/invitations', {
      method: 'POST',
      body: JSON.stringify({ workspaceId, email: inviteEmail, role: inviteRole }),
    });
    const json = await res.json();
    if (!res.ok) {
      setInviteError(json.error || 'Failed to send invite.');
      return;
    }
    setInviteEmail('');
    await loadCollaborators();
  };

  const handleRoleChange = async (memberId: number, role: string) => {
    const res = await authFetch(`/api/members/${memberId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
    if (res.ok) await loadCollaborators();
  };

  const copyInviteLink = (token: string) => {
    const url = `${window.location.origin}/?invite=${token}`;
    navigator.clipboard.writeText(url);
    setCopiedToken(token);
    setTimeout(() => setCopiedToken(null), 2000);
  };

  const sortedLeaderboard = [...members].sort(
    (a, b) => (b.recordsSubmitted || 0) - (a.recordsSubmitted || 0),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Collaborators & Access Control
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Manage workspace roles, shareable invitations, live presence, and contribution metrics
          </p>
        </div>
        <div className="text-xs font-medium text-slate-600 dark:text-slate-400 flex items-center gap-2">
          <Radio className="w-3.5 h-3.5 text-emerald-600" />
          <span className="font-mono tabular-nums">{onlineCollaborators.length} active via WebSocket</span>
        </div>
      </div>

      {/* Invite Form */}
      {canManageUsers && (
        <form
          onSubmit={handleInvite}
          className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3"
        >
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[220px]">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Invite Teammate by Email
              </label>
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="analyst@company.com"
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="w-52">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Assigned RBAC Role
              </label>
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as RoleName)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {ALL_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-4 h-4" />
              Create Invite Link
            </button>
          </div>
          {inviteError && <p className="text-xs text-rose-600">{inviteError}</p>}
        </form>
      )}

      {/* Team Directory & Contribution Leaderboard */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Workspace Members ({members.length})
            </h2>
          </div>
          {loading ? (
            <div className="p-8 text-center text-xs text-slate-400">Loading collaborators...</div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {members.map((m) => {
                const isOnline = onlineCollaborators.some((oc) => oc.email === m.email);
                const initials = (m.displayName || 'U')
                  .split(' ')
                  .map((p: string) => p[0])
                  .join('')
                  .slice(0, 2)
                  .toUpperCase();
                return (
                  <div
                    key={m.memberId}
                    className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden shrink-0 flex items-center justify-center text-xs font-semibold text-slate-700 dark:text-slate-200">
                        {m.avatarUrl ? (
                          <img
                            src={m.avatarUrl}
                            alt={m.displayName}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).style.display = 'none';
                            }}
                          />
                        ) : (
                          initials
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {m.displayName}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {m.jobTitle || 'Collaborator'} · {m.email}
                          {isOnline && (
                            <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                              {' '}
                              · Online
                            </span>
                          )}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {m.recordsSubmitted} records
                      </span>
                      {canManageUsers ? (
                        <select
                          value={m.role}
                          onChange={(e) => handleRoleChange(m.memberId, e.target.value)}
                          className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          {ALL_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                          {m.role}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Contribution Leaderboard */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Award className="w-4 h-4 text-blue-600" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Contribution Leaderboard
            </h2>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {sortedLeaderboard.map((m, idx) => (
              <div key={m.memberId} className="py-2.5 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="font-mono text-slate-400 w-5">0{idx + 1}.</span>
                  <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                    {m.displayName}
                  </span>
                </div>
                <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                  {m.recordsSubmitted} total · {m.approvedRecords} approved
                </span>
              </div>
            ))}
          </div>

          {invitations.length > 0 && (
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Invitations
              </h3>
              {invitations.map((inv) => (
                <div
                  key={inv.id}
                  className="flex items-center justify-between gap-2 text-xs py-1.5"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-slate-800 dark:text-slate-200 truncate">
                      {inv.email}
                    </p>
                    <p className="text-slate-500">
                      {inv.role} · {inv.status}
                    </p>
                  </div>
                  {inv.status === 'pending' && (
                    <button
                      onClick={() => copyInviteLink(inv.token)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
                    >
                      {copiedToken === inv.token ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-600" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          Link
                        </>
                      )}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
