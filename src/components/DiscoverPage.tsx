import React, { useState, useEffect } from 'react';
import {
  Search, Heart, Users, ShieldCheck, Globe, UserPlus, Check,
  Clock, Flag, Ban, MessageCircle, X, Loader2
} from 'lucide-react';
import {
  db, collection, query, where, limit, getDocs, addDoc, deleteDoc, doc,
  handleFirestoreError, OperationType
} from '../firebase';
import { UserProfile, ConnectionRequest, LikeItem } from '../types';

interface DiscoverPageProps {
  currentUser: UserProfile;
  onOpenChat: (targetUid: string) => void;
}

export const DiscoverPage: React.FC<DiscoverPageProps> = ({ currentUser, onOpenChat }) => {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [likes, setLikes] = useState<LikeItem[]>([]);
  const [connections, setConnections] = useState<ConnectionRequest[]>([]);
  const [blockedUids, setBlockedUids] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCountry, setSelectedCountry] = useState('All');
  const [selectedInterest, setSelectedInterest] = useState('All');
  const [onlyOnline, setOnlyOnline] = useState(false);

  const [viewedProfile, setViewedProfile] = useState<UserProfile | null>(null);
  const [reportTarget, setReportTarget] = useState<UserProfile | null>(null);
  const [reportReason, setReportReason] = useState('Inappropriate profile or behavior');
  const [statusBanner, setStatusBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    const loadDiscoverData = async () => {
      setLoading(true);
      try {
        // Scoped query matching firestore.rules (Youth vs Adult isolation)
        const usersQuery = query(
          collection(db, 'users'),
          where('accountMode', '==', currentUser.accountMode),
          limit(50)
        );
        const likesQuery = query(collection(db, 'likes'), where('likerUid', '==', currentUser.uid));
        const sentConnQuery = query(collection(db, 'connections'), where('senderUid', '==', currentUser.uid));
        const recvConnQuery = query(collection(db, 'connections'), where('receiverUid', '==', currentUser.uid));
        const blocksQuery = query(collection(db, 'blocks'), where('blockerUid', '==', currentUser.uid));

        const [usersSnap, likesSnap, sentSnap, recvSnap, blocksSnap] = await Promise.all([
          getDocs(usersQuery),
          getDocs(likesQuery),
          getDocs(sentConnQuery),
          getDocs(recvConnQuery),
          getDocs(blocksQuery),
        ]);

        if (!active) return;

        const fetchedUsers: UserProfile[] = [];
        usersSnap.forEach((d) => {
          if (d.id !== currentUser.uid) {
            const data = d.data() as UserProfile;
            if (!data.isSuspended) {
              fetchedUsers.push({ ...data, id: d.id, uid: data.uid || d.id });
            }
          }
        });
        setUsers(fetchedUsers);

        const fetchedLikes: LikeItem[] = [];
        likesSnap.forEach((d) => {
          const data = d.data() as Omit<LikeItem, 'id'>;
          fetchedLikes.push({ ...data, id: d.id });
        });
        setLikes(fetchedLikes);

        const connMap = new Map<string, ConnectionRequest>();
        sentSnap.forEach((d) => {
          const data = d.data() as Omit<ConnectionRequest, 'id'>;
          connMap.set(d.id, { ...data, id: d.id });
        });
        recvSnap.forEach((d) => {
          const data = d.data() as Omit<ConnectionRequest, 'id'>;
          connMap.set(d.id, { ...data, id: d.id });
        });
        setConnections(Array.from(connMap.values()));

        const blocked: string[] = [];
        blocksSnap.forEach((d) => {
          const uid = d.data().blockedUid;
          if (uid) blocked.push(uid);
        });
        setBlockedUids(blocked);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'users');
      } finally {
        if (active) setLoading(false);
      }
    };

    loadDiscoverData();
    return () => {
      active = false;
    };
  }, [currentUser.uid, currentUser.accountMode]);

  const showToast = (type: 'success' | 'error', text: string) => {
    setStatusBanner({ type, text });
    setTimeout(() => setStatusBanner(null), 4000);
  };

  const getConnectionStatus = (targetUid: string): ConnectionRequest | undefined => {
    return connections.find(
      (c) =>
        (c.senderUid === currentUser.uid && c.receiverUid === targetUid) ||
        (c.receiverUid === currentUser.uid && c.senderUid === targetUid)
    );
  };

  const handleToggleLike = async (targetUser: UserProfile) => {
    const existing = likes.find((l) => l.likerUid === currentUser.uid && l.likedUid === targetUser.uid);
    try {
      if (existing) {
        await deleteDoc(doc(db, 'likes', existing.id));
        setLikes((prev) => prev.filter((l) => l.id !== existing.id));
      } else {
        const nowIso = new Date().toISOString();
        const ref = await addDoc(collection(db, 'likes'), {
          likerUid: currentUser.uid,
          likedUid: targetUser.uid,
          createdAt: nowIso,
        });
        setLikes((prev) => [...prev, { id: ref.id, likerUid: currentUser.uid, likedUid: targetUser.uid, createdAt: nowIso }]);
      }
    } catch (err: any) {
      showToast('error', err?.message || 'Could not update profile like.');
    }
  };

  const handleSendConnectionRequest = async (targetUser: UserProfile) => {
    if (getConnectionStatus(targetUser.uid)) return;
    try {
      const nowIso = new Date().toISOString();
      const newConn = {
        senderUid: currentUser.uid,
        receiverUid: targetUser.uid,
        accountMode: currentUser.accountMode,
        status: 'pending' as const,
        createdAt: nowIso,
      };
      const ref = await addDoc(collection(db, 'connections'), newConn);
      setConnections((prev) => [...prev, { ...newConn, id: ref.id }]);

      await addDoc(collection(db, 'notifications'), {
        recipientUid: targetUser.uid,
        senderUid: currentUser.uid,
        type: 'connection_request',
        message: `${currentUser.displayName} (@${currentUser.username}) sent you a connection request.`,
        read: false,
        createdAt: nowIso,
      });

      showToast('success', `Connection request sent to ${targetUser.displayName}.`);
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to send connection request.');
    }
  };

  const handleBlockUser = async (targetUser: UserProfile) => {
    try {
      await addDoc(collection(db, 'blocks'), {
        blockerUid: currentUser.uid,
        blockedUid: targetUser.uid,
        createdAt: new Date().toISOString(),
      });
      setBlockedUids((prev) => [...prev, targetUser.uid]);
      setViewedProfile(null);
      showToast('success', `${targetUser.displayName} has been blocked.`);
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to block user.');
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportTarget) return;
    try {
      await addDoc(collection(db, 'reports'), {
        reporterUid: currentUser.uid,
        reportedUid: reportTarget.uid,
        reason: reportReason.trim(),
        status: 'pending',
        createdAt: new Date().toISOString(),
      });
      setReportTarget(null);
      setViewedProfile(null);
      showToast('success', 'Report submitted to LOVE LINK moderation.');
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to submit report.');
    }
  };

  const filteredUsers = users.filter((u) => {
    if (blockedUids.includes(u.uid)) return false;
    if (onlyOnline && !u.onlineStatus) return false;
    if (selectedCountry !== 'All' && u.country !== selectedCountry) return false;
    if (selectedInterest !== 'All' && !(u.interests || []).includes(selectedInterest)) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      if (!u.displayName.toLowerCase().includes(q) && !u.username.toLowerCase().includes(q)) {
        return false;
      }
    }
    return true;
  });

  const allCountries = Array.from(new Set(users.map((u) => u.country).filter(Boolean))).sort();
  const allInterests = Array.from(new Set(users.flatMap((u) => u.interests || []))).sort();

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium text-purple-300">
            <ShieldCheck className="w-4 h-4 text-purple-400" />
            <span>
              {currentUser.accountMode === 'youth'
                ? 'Youth Mode Discovery (Ages 10–17 Only)'
                : 'Adult Mode Discovery (Ages 18+ Only)'}
            </span>
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-white">Discover People</h1>
          <p className="text-sm text-slate-400">
            Browse verified profiles, filter by country and interests, and send connection requests.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setOnlyOnline((prev) => !prev)}
          className={`px-4 py-2.5 rounded-xl text-xs font-semibold border flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
            onlyOnline
              ? 'bg-emerald-950/60 border-emerald-500/60 text-emerald-300'
              : 'bg-[#100c1c] border-purple-500/25 text-slate-300 hover:border-purple-400/50'
          }`}
        >
          <span className={`w-2 h-2 rounded-full ${onlyOnline ? 'bg-emerald-400' : 'bg-slate-500'}`} />
          <span>Online Users Only</span>
        </button>
      </div>

      {statusBanner && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between ${
            statusBanner.type === 'success'
              ? 'bg-purple-950/70 border-purple-500/40 text-purple-200'
              : 'bg-red-950/70 border-red-500/40 text-red-200'
          }`}
        >
          <span>{statusBanner.text}</span>
          <button type="button" onClick={() => setStatusBanner(null)} className="text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Search and Filters */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-[#100c1c] border border-purple-500/20 p-4 rounded-2xl">
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by username or full name..."
            className="w-full bg-[#090710] border border-purple-500/25 rounded-xl pl-10 pr-4 py-2.5 text-xs text-slate-100 focus:outline-none focus:border-purple-400"
          />
        </div>

        <select
          value={selectedCountry}
          onChange={(e) => setSelectedCountry(e.target.value)}
          className="bg-[#090710] border border-purple-500/25 rounded-xl px-4 py-2.5 text-xs text-slate-100 focus:outline-none focus:border-purple-400"
        >
          <option value="All">All Countries</option>
          {allCountries.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <select
          value={selectedInterest}
          onChange={(e) => setSelectedInterest(e.target.value)}
          className="bg-[#090710] border border-purple-500/25 rounded-xl px-4 py-2.5 text-xs text-slate-100 focus:outline-none focus:border-purple-400"
        >
          <option value="All">All Interests</option>
          {allInterests.map((i) => (
            <option key={i} value={i}>
              {i}
            </option>
          ))}
        </select>
      </div>

      {/* Results Grid */}
      {loading ? (
        <div className="py-20 flex flex-col items-center justify-center gap-3 text-purple-300">
          <Loader2 className="w-8 h-8 animate-spin" />
          <p className="text-xs text-slate-400">Loading verified profiles...</p>
        </div>
      ) : filteredUsers.length === 0 ? (
        <div className="py-16 text-center space-y-3 bg-[#100c1c] rounded-3xl border border-purple-500/20">
          <Users className="w-12 h-12 text-purple-500/40 mx-auto" />
          <h3 className="text-lg font-bold text-white">No matching profiles found</h3>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            {users.length === 0
              ? `No other verified ${currentUser.accountMode === 'youth' ? 'Youth Mode' : 'Adult Mode'} members have joined yet.`
              : 'Try clearing your search text or filter selections.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {filteredUsers.map((profile) => {
            const isLiked = likes.some((l) => l.likerUid === currentUser.uid && l.likedUid === profile.uid);
            const conn = getConnectionStatus(profile.uid);

            return (
              <div
                key={profile.uid}
                className="rounded-2xl bg-[#100c1c] border border-purple-500/20 overflow-hidden flex flex-col group hover:border-purple-400/50 transition-all shadow-xl"
              >
                <div
                  className="relative h-60 overflow-hidden cursor-pointer bg-[#090710]"
                  onClick={() => setViewedProfile(profile)}
                >
                  <img
                    src={profile.avatar || '/src/assets/images/profile_avatar_1_1796823338867.jpg'}
                    alt={profile.displayName}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    referrerPolicy="no-referrer"
                  />

                  <div className="absolute top-3 right-3 bg-[#06050a]/85 backdrop-blur-md px-2.5 py-1 rounded-lg text-[11px] font-medium text-slate-200 border border-purple-500/30 flex items-center gap-1.5">
                    <span className={`w-1.5 h-1.5 rounded-full ${profile.onlineStatus ? 'bg-emerald-400' : 'bg-slate-500'}`} />
                    <span>{profile.onlineStatus ? 'Online' : 'Offline'}</span>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggleLike(profile);
                    }}
                    aria-label={isLiked ? 'Unlike profile' : 'Like profile'}
                    className={`absolute top-3 left-3 p-2 rounded-xl backdrop-blur-md border transition-transform hover:scale-105 ${
                      isLiked
                        ? 'bg-fuchsia-600 text-white border-fuchsia-400'
                        : 'bg-[#06050a]/80 text-slate-300 border-purple-500/30 hover:text-white'
                    }`}
                  >
                    <Heart className={`w-4 h-4 ${isLiked ? 'fill-white' : ''}`} />
                  </button>
                </div>

                <div className="p-4 flex-1 flex flex-col justify-between space-y-4">
                  <div className="space-y-1 cursor-pointer" onClick={() => setViewedProfile(profile)}>
                    <h3 className="text-base font-bold text-white truncate">
                      {profile.displayName}, {profile.age}
                    </h3>
                    <p className="text-xs text-purple-300 flex items-center gap-1.5 truncate">
                      <span>@{profile.username}</span>
                      <span>·</span>
                      <Globe className="w-3 h-3 shrink-0" />
                      <span className="truncate">{profile.country}</span>
                    </p>
                    <p className="text-xs text-slate-400 line-clamp-2 pt-1 leading-relaxed">{profile.bio}</p>
                  </div>

                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-1.5">
                      {(profile.interests || []).slice(0, 3).map((interest) => (
                        <span
                          key={interest}
                          className="text-[11px] px-2 py-0.5 bg-purple-950/60 text-purple-200 rounded-md border border-purple-500/25"
                        >
                          {interest}
                        </span>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-purple-500/15">
                      <button
                        type="button"
                        onClick={() => setViewedProfile(profile)}
                        className="py-2 bg-[#161126] hover:bg-[#1d1633] text-purple-200 text-xs font-semibold rounded-xl border border-purple-500/25 whitespace-nowrap"
                      >
                        View Profile
                      </button>

                      {conn?.status === 'accepted' ? (
                        <button
                          type="button"
                          onClick={() => onOpenChat(profile.uid)}
                          className="py-2 bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-300 border border-emerald-500/40 text-xs font-semibold rounded-xl flex items-center justify-center gap-1 whitespace-nowrap"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>Message</span>
                        </button>
                      ) : conn?.status === 'pending' ? (
                        <button
                          type="button"
                          disabled
                          className="py-2 bg-purple-950/40 text-purple-300/70 border border-purple-500/20 text-xs font-semibold rounded-xl flex items-center justify-center gap-1 whitespace-nowrap"
                        >
                          <Clock className="w-3.5 h-3.5" />
                          <span>Pending</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleSendConnectionRequest(profile)}
                          className="py-2 bg-gradient-to-r from-purple-600 to-fuchsia-600 text-white text-xs font-semibold rounded-xl hover:opacity-95 flex items-center justify-center gap-1 whitespace-nowrap"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>Connect</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Full Profile Modal */}
      {viewedProfile && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#100c1c] border border-purple-500/30 rounded-3xl max-w-lg w-full p-6 sm:p-8 space-y-6 relative shadow-2xl">
            <button
              type="button"
              onClick={() => setViewedProfile(null)}
              className="absolute top-5 right-5 text-slate-400 hover:text-white"
              aria-label="Close profile"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-4 border-b border-purple-500/20 pb-5">
              <img
                src={viewedProfile.avatar || '/src/assets/images/profile_avatar_1_1796823338867.jpg'}
                alt={viewedProfile.displayName}
                className="w-20 h-20 rounded-2xl object-cover border-2 border-purple-500/60"
                referrerPolicy="no-referrer"
              />
              <div className="min-w-0">
                <h3 className="text-xl font-bold text-white truncate">{viewedProfile.displayName}</h3>
                <p className="text-xs text-purple-300">
                  @{viewedProfile.username} · {viewedProfile.country}
                </p>
                <p className="text-xs text-slate-400 pt-1">
                  Age {viewedProfile.age} · {viewedProfile.accountMode === 'youth' ? 'Youth Mode' : 'Adult Mode'} ·{' '}
                  {viewedProfile.onlineStatus ? 'Online' : 'Offline'}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-purple-300">Biography</h4>
              <p className="text-sm text-slate-300 leading-relaxed">
                {viewedProfile.bio || 'No biography provided yet.'}
              </p>
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-purple-300">Interests</h4>
              <div className="flex flex-wrap gap-2">
                {(viewedProfile.interests || []).map((interest) => (
                  <span
                    key={interest}
                    className="px-3 py-1 bg-purple-950/70 text-purple-200 rounded-lg text-xs border border-purple-500/30"
                  >
                    {interest}
                  </span>
                ))}
              </div>
            </div>

            <div className="pt-4 border-t border-purple-500/20 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleBlockUser(viewedProfile)}
                  className="px-3 py-2 bg-[#161126] hover:bg-red-950/60 text-xs text-slate-300 hover:text-red-200 rounded-xl border border-purple-500/20 flex items-center gap-1.5"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>Block</span>
                </button>
                <button
                  type="button"
                  onClick={() => setReportTarget(viewedProfile)}
                  className="px-3 py-2 bg-[#161126] hover:bg-amber-950/60 text-xs text-slate-300 hover:text-amber-200 rounded-xl border border-purple-500/20 flex items-center gap-1.5"
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>Report</span>
                </button>
              </div>

              {(() => {
                const conn = getConnectionStatus(viewedProfile.uid);
                if (conn?.status === 'accepted') {
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenChat(viewedProfile.uid);
                        setViewedProfile(null);
                      }}
                      className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-xs text-white font-semibold rounded-xl flex items-center gap-1.5"
                    >
                      <Check className="w-4 h-4" />
                      <span>Connected · Message</span>
                    </button>
                  );
                }
                if (conn?.status === 'pending') {
                  return (
                    <span className="px-4 py-2.5 bg-purple-950/60 text-xs text-purple-300 rounded-xl border border-purple-500/30">
                      Connection Request Pending
                    </span>
                  );
                }
                return (
                  <button
                    type="button"
                    onClick={() => handleSendConnectionRequest(viewedProfile)}
                    className="px-5 py-2.5 bg-gradient-to-r from-purple-600 to-fuchsia-600 text-xs text-white font-semibold rounded-xl hover:opacity-95"
                  >
                    Send Connection Request
                  </button>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Report Modal */}
      {reportTarget && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitReport}
            className="bg-[#100c1c] border border-purple-500/30 rounded-3xl max-w-md w-full p-6 space-y-4"
          >
            <h3 className="text-lg font-bold text-white">Report @{reportTarget.username}</h3>
            <p className="text-xs text-slate-400">
              Help keep LOVE LINK safe. Reports are reviewed by platform moderators.
            </p>
            <textarea
              rows={3}
              required
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="w-full bg-[#090710] border border-purple-500/30 rounded-xl p-3 text-xs text-white focus:outline-none focus:border-purple-400"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="px-4 py-2 text-xs text-slate-300 bg-[#161126] rounded-xl"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-500 rounded-xl"
              >
                Submit Report
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
