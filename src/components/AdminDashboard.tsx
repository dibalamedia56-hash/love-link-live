import React, { useState, useEffect } from 'react';
import {
  ShieldAlert, Users, Flag, Radio, Ban, CheckCircle2, Trash2, Loader2
} from 'lucide-react';
import {
  db, collection, getDocs, query, limit, updateDoc, deleteDoc, doc, handleFirestoreError, OperationType
} from '../firebase';
import { UserProfile, ReportItem, LiveRoomSession } from '../types';

interface AdminDashboardProps {
  currentUser: UserProfile;
  isAuthorizedAdmin: boolean;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({ currentUser, isAuthorizedAdmin }) => {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [liveRooms, setLiveRooms] = useState<LiveRoomSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [section, setSection] = useState<'users' | 'reports' | 'rooms'>('users');

  useEffect(() => {
    if (!isAuthorizedAdmin) {
      setLoading(false);
      return;
    }

    let active = true;
    const loadAdminData = async () => {
      setLoading(true);
      try {
        const [usersSnap, reportsSnap, roomsSnap] = await Promise.all([
          getDocs(query(collection(db, 'users'), limit(200))),
          getDocs(query(collection(db, 'reports'), limit(200))),
          getDocs(query(collection(db, 'liveRooms'), limit(100))),
        ]);

        if (!active) return;

        const uList: UserProfile[] = [];
        usersSnap.forEach((d) => {
          const data = d.data() as UserProfile;
          uList.push({ ...data, uid: data.uid || d.id, id: d.id });
        });
        setUsers(uList);

        const rList: ReportItem[] = [];
        reportsSnap.forEach((d) => {
          const data = d.data() as Omit<ReportItem, 'id'>;
          rList.push({ ...data, id: d.id });
        });
        rList.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        setReports(rList);

        const lList: LiveRoomSession[] = [];
        roomsSnap.forEach((d) => {
          const data = d.data() as Omit<LiveRoomSession, 'id'>;
          lList.push({ ...data, id: d.id });
        });
        setLiveRooms(lList);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'admin_dashboard');
      } finally {
        if (active) setLoading(false);
      }
    };

    loadAdminData();
    return () => {
      active = false;
    };
  }, [isAuthorizedAdmin]);

  if (!isAuthorizedAdmin) {
    return (
      <div className="max-w-xl mx-auto py-16 text-center space-y-3 bg-red-950/20 border border-red-500/30 rounded-3xl p-8">
        <ShieldAlert className="w-12 h-12 text-red-400 mx-auto" />
        <h2 className="text-xl font-bold text-white">Access Denied</h2>
        <p className="text-xs text-slate-300">
          Administrative privileges are restricted to authorized LOVE LINK moderators.
        </p>
      </div>
    );
  }

  const handleToggleSuspend = async (target: UserProfile) => {
    if (target.uid === currentUser.uid) return;
    const nextState = !target.isSuspended;
    await updateDoc(doc(db, 'users', target.uid), { isSuspended: nextState });
    setUsers((prev) => prev.map((u) => (u.uid === target.uid ? { ...u, isSuspended: nextState } : u)));
  };

  const handleResolveReport = async (reportId: string) => {
    await updateDoc(doc(db, 'reports', reportId), { status: 'resolved' });
    setReports((prev) => prev.map((r) => (r.id === reportId ? { ...r, status: 'resolved' } : r)));
  };

  const handleTerminateRoom = async (roomId: string) => {
    await deleteDoc(doc(db, 'liveRooms', roomId));
    setLiveRooms((prev) => prev.filter((r) => r.id !== roomId));
  };

  const youthCount = users.filter((u) => u.accountMode === 'youth').length;
  const adultCount = users.filter((u) => u.accountMode === 'adult').length;
  const pendingReportsCount = reports.filter((r) => r.status === 'pending').length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-white">LOVE LINK Administration</h1>
        <p className="text-sm text-slate-400">
          Role-based moderation console for accounts, Youth/Adult safety reports, and Live Rooms.
        </p>
      </div>

      {/* Platform Statistics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl bg-[#100c1c] border border-purple-500/20 space-y-1">
          <p className="text-xs text-slate-400">Registered Users</p>
          <p className="text-2xl font-bold text-white tabular-nums">{users.length}</p>
        </div>
        <div className="p-5 rounded-2xl bg-[#100c1c] border border-purple-500/20 space-y-1">
          <p className="text-xs text-slate-400">Youth / Adult Split</p>
          <p className="text-2xl font-bold text-purple-300 tabular-nums">
            {youthCount} / {adultCount}
          </p>
        </div>
        <div className="p-5 rounded-2xl bg-[#100c1c] border border-purple-500/20 space-y-1">
          <p className="text-xs text-slate-400">Pending Reports</p>
          <p className="text-2xl font-bold text-amber-300 tabular-nums">{pendingReportsCount}</p>
        </div>
        <div className="p-5 rounded-2xl bg-[#100c1c] border border-purple-500/20 space-y-1">
          <p className="text-xs text-slate-400">Active Live Rooms</p>
          <p className="text-2xl font-bold text-fuchsia-300 tabular-nums">{liveRooms.length}</p>
        </div>
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setSection('users')}
          className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 border ${
            section === 'users'
              ? 'bg-purple-600 text-white border-purple-400'
              : 'bg-[#100c1c] text-slate-300 border-purple-500/20'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>Users ({users.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setSection('reports')}
          className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 border ${
            section === 'reports'
              ? 'bg-purple-600 text-white border-purple-400'
              : 'bg-[#100c1c] text-slate-300 border-purple-500/20'
          }`}
        >
          <Flag className="w-3.5 h-3.5" />
          <span>Reports ({pendingReportsCount})</span>
        </button>
        <button
          type="button"
          onClick={() => setSection('rooms')}
          className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 border ${
            section === 'rooms'
              ? 'bg-purple-600 text-white border-purple-400'
              : 'bg-[#100c1c] text-slate-300 border-purple-500/20'
          }`}
        >
          <Radio className="w-3.5 h-3.5" />
          <span>Live Rooms ({liveRooms.length})</span>
        </button>
      </div>

      {loading ? (
        <div className="py-16 flex justify-center">
          <Loader2 className="w-8 h-8 animate-spin text-purple-400" />
        </div>
      ) : (
        <div className="bg-[#100c1c] border border-purple-500/25 rounded-3xl p-6 space-y-3">
          {section === 'users' &&
            users.map((u) => (
              <div
                key={u.uid}
                className="p-4 rounded-2xl bg-[#090710] border border-purple-500/20 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="space-y-0.5">
                  <p className="text-sm font-bold text-white">
                    {u.displayName} (@{u.username})
                  </p>
                  <p className="text-xs text-slate-400">
                    Mode: {u.accountMode} (Age {u.age}) · {u.country} · Phone ···{u.phoneLast4} · Role: {u.role}
                  </p>
                </div>
                {u.uid !== currentUser.uid && (
                  <button
                    type="button"
                    onClick={() => handleToggleSuspend(u)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 ${
                      u.isSuspended
                        ? 'bg-emerald-600 text-white'
                        : 'bg-red-950/70 hover:bg-red-700 text-red-200 border border-red-500/40'
                    }`}
                  >
                    <Ban className="w-3.5 h-3.5" />
                    <span>{u.isSuspended ? 'Unsuspend' : 'Suspend Account'}</span>
                  </button>
                )}
              </div>
            ))}

          {section === 'reports' &&
            (reports.length === 0 ? (
              <p className="text-xs text-slate-400">No reports submitted.</p>
            ) : (
              reports.map((r) => (
                <div
                  key={r.id}
                  className="p-4 rounded-2xl bg-[#090710] border border-purple-500/20 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-white">
                      Reported UID: {r.reportedUid} · Status: {r.status}
                    </p>
                    <p className="text-xs text-slate-300">{r.reason}</p>
                    <p className="text-[11px] text-slate-500">Reporter: {r.reporterUid}</p>
                  </div>
                  {r.status === 'pending' && (
                    <button
                      type="button"
                      onClick={() => handleResolveReport(r.id)}
                      className="px-3.5 py-2 bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Mark Resolved</span>
                    </button>
                  )}
                </div>
              ))
            ))}

          {section === 'rooms' &&
            (liveRooms.length === 0 ? (
              <p className="text-xs text-slate-400">No active Live Rooms.</p>
            ) : (
              liveRooms.map((room) => (
                <div
                  key={room.id}
                  className="p-4 rounded-2xl bg-[#090710] border border-purple-500/20 flex flex-wrap items-center justify-between gap-4"
                >
                  <div>
                    <p className="text-sm font-bold text-white">{room.title}</p>
                    <p className="text-xs text-slate-400">
                      Host: {room.hostName} · Mode: {room.audienceMode} · {room.participants.length}/10 participants
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleTerminateRoom(room.id)}
                    className="px-3.5 py-2 bg-red-600 hover:bg-red-500 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>End Room</span>
                  </button>
                </div>
              ))
            ))}
        </div>
      )}
    </div>
  );
};
