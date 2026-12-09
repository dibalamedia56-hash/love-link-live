import React, { useState, useEffect } from 'react';
import {
  User as UserIcon, Bell, Settings, ShieldCheck, Camera, Check, X,
  Lock, Trash2, LogOut, Ban, Loader2, KeyRound, UserCheck, AlertTriangle
} from 'lucide-react';
import {
  auth, db, doc, getDoc, setDoc, updateDoc, deleteDoc, collection, query, where,
  limit, getDocs, addDoc, signOut, updatePassword, deleteUser, mapFirebaseAuthError,
  handleFirestoreError, OperationType
} from '../firebase';
import {
  UserProfile, UserSettingsData, AppNotification, ConnectionRequest
} from '../types';
import { COUNTRIES } from '../data/countries';
import { CountrySelector } from './CountrySelector';
import { filterYouthContent, hashPassword, verifyPassword, sha256Hex } from '../utils/crypto';

interface ProfileSettingsPageProps {
  currentUser: UserProfile;
  notifications: AppNotification[];
  initialSubTab?: 'profile' | 'requests' | 'notifications' | 'settings';
  onProfileUpdated: (updated: UserProfile) => void;
  onLoggedOut: () => void;
  onOpenChat: (targetUid: string) => void;
}

const PRESET_AVATARS = [
  '/src/assets/images/profile_avatar_1_1796823338867.jpg',
  '/src/assets/images/profile_avatar_2_1796823338646.jpg',
  '/src/assets/images/profile_avatar_3_1796823338325.jpg',
  '/src/assets/images/profile_avatar_4_1796823338401.jpg',
];

export const ProfileSettingsPage: React.FC<ProfileSettingsPageProps> = ({
  currentUser,
  notifications,
  initialSubTab = 'profile',
  onProfileUpdated,
  onLoggedOut,
  onOpenChat,
}) => {
  const [subTab, setSubTab] = useState<'profile' | 'requests' | 'notifications' | 'settings'>(initialSubTab);

  // Profile Edit State
  const [displayName, setDisplayName] = useState(currentUser.displayName);
  const [username, setUsername] = useState(currentUser.username);
  const [countryName, setCountryName] = useState(currentUser.country);
  const [bio, setBio] = useState(currentUser.bio);
  const [interestsText, setInterestsText] = useState((currentUser.interests || []).join(', '));
  const [avatar, setAvatar] = useState(currentUser.avatar);
  const [onlineStatus, setOnlineStatus] = useState(currentUser.onlineStatus);
  const [guardianContact, setGuardianContact] = useState(currentUser.guardianContact || '');
  const [savingProfile, setSavingProfile] = useState(false);

  // Connection Requests State
  const [pendingIncoming, setPendingIncoming] = useState<Array<{ req: ConnectionRequest; user?: UserProfile }>>([]);
  const [acceptedConnections, setAcceptedConnections] = useState<UserProfile[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(false);

  // Settings & Blocked Users
  const [settings, setSettings] = useState<UserSettingsData>({
    uid: currentUser.uid,
    privacyProfileVisible: currentUser.accountMode === 'adult',
    notifyConnectionReqs: true,
    notifyMessages: true,
    notifyLiveInvites: true,
    notifyRoomActivity: true,
    strictContentFilter: currentUser.accountMode === 'youth',
    requireGuardianApproval: currentUser.accountMode === 'youth',
  });
  const [blockedList, setBlockedList] = useState<Array<{ blockId: string; user?: UserProfile; blockedUid: string }>>([]);

  // Password Change
  const [currentPass, setCurrentPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmNewPass, setConfirmNewPass] = useState('');
  const [changingPass, setChangingPass] = useState(false);

  // Delete Account
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  // Feedback
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const showMessage = (type: 'success' | 'error', text: string) => {
    setBanner({ type, text });
    setTimeout(() => setBanner(null), 5000);
  };

  // Load Settings, Blocked Users, and Connection Requests
  useEffect(() => {
    let active = true;
    const loadExtras = async () => {
      setLoadingRequests(true);
      try {
        const [settingsSnap, blocksSnap, recvSnap, sentSnap, usersSnap] = await Promise.all([
          getDoc(doc(db, 'userSettings', currentUser.uid)),
          getDocs(query(collection(db, 'blocks'), where('blockerUid', '==', currentUser.uid))),
          getDocs(query(collection(db, 'connections'), where('receiverUid', '==', currentUser.uid))),
          getDocs(query(collection(db, 'connections'), where('senderUid', '==', currentUser.uid))),
          getDocs(query(collection(db, 'users'), where('accountMode', '==', currentUser.accountMode), limit(100))),
        ]);

        if (!active) return;

        if (settingsSnap.exists()) {
          setSettings(settingsSnap.data() as UserSettingsData);
        }

        const usersByUid = new Map<string, UserProfile>();
        usersSnap.forEach((d) => {
          const u = d.data() as UserProfile;
          usersByUid.set(u.uid || d.id, { ...u, uid: u.uid || d.id, id: d.id });
        });

        const blocksArr: Array<{ blockId: string; user?: UserProfile; blockedUid: string }> = [];
        blocksSnap.forEach((d) => {
          const bUid = d.data().blockedUid;
          blocksArr.push({ blockId: d.id, blockedUid: bUid, user: usersByUid.get(bUid) });
        });
        setBlockedList(blocksArr);

        const incoming: Array<{ req: ConnectionRequest; user?: UserProfile }> = [];
        const accepted: UserProfile[] = [];

        recvSnap.forEach((d) => {
          const c = { ...(d.data() as Omit<ConnectionRequest, 'id'>), id: d.id };
          if (c.status === 'pending') {
            incoming.push({ req: c, user: usersByUid.get(c.senderUid) });
          } else if (c.status === 'accepted') {
            const partner = usersByUid.get(c.senderUid);
            if (partner) accepted.push(partner);
          }
        });

        sentSnap.forEach((d) => {
          const c = d.data() as ConnectionRequest;
          if (c.status === 'accepted') {
            const partner = usersByUid.get(c.receiverUid);
            if (partner && !accepted.some((a) => a.uid === partner.uid)) {
              accepted.push(partner);
            }
          }
        });

        setPendingIncoming(incoming);
        setAcceptedConnections(accepted);
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, 'userSettings');
      } finally {
        if (active) setLoadingRequests(false);
      }
    };

    loadExtras();
    return () => {
      active = false;
    };
  }, [currentUser.uid, currentUser.accountMode]);

  // Image File Upload (compressed client-side to fit Firestore cleanly)
  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) {
      showMessage('error', 'Please select a valid image file.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxSize = 200;
        let { width, height } = img;
        if (width > height && width > maxSize) {
          height = (height * maxSize) / width;
          width = maxSize;
        } else if (height > maxSize) {
          width = (width * maxSize) / height;
          height = maxSize;
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', 0.65);
        setAvatar(compressed);
      };
      if (typeof reader.result === 'string') {
        img.src = reader.result;
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUsername = username.trim().replace(/^@/, '');
    const cleanLower = cleanUsername.toLowerCase();

    if (!/^[a-zA-Z0-9_]{3,24}$/.test(cleanUsername)) {
      showMessage('error', 'Username must be 3–24 characters using letters, numbers, and underscores.');
      return;
    }

    if (currentUser.accountMode === 'youth') {
      const bioCheck = filterYouthContent(bio);
      if (!bioCheck.safe) {
        showMessage('error', bioCheck.reason || 'Bio blocked by Youth Mode safety filter.');
        return;
      }
    }

    setSavingProfile(true);
    try {
      const oldLower = (currentUser.usernameLower || currentUser.username).toLowerCase();
      if (cleanLower !== oldLower) {
        const unameSnap = await getDoc(doc(db, 'usernames', cleanLower));
        if (unameSnap.exists()) {
          showMessage('error', `Username "@${cleanUsername}" is already taken.`);
          setSavingProfile(false);
          return;
        }
        await setDoc(doc(db, 'usernames', cleanLower), {
          uid: currentUser.uid,
          createdAt: new Date().toISOString(),
        });
        await deleteDoc(doc(db, 'usernames', oldLower)).catch(() => {});
      }

      const interests = interestsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 10);

      const updates: Partial<UserProfile> = {
        displayName: displayName.trim(),
        username: cleanUsername,
        usernameLower: cleanLower,
        country: countryName,
        bio: bio.trim(),
        interests,
        avatar,
        onlineStatus,
        ...(currentUser.accountMode === 'youth' ? { guardianContact: guardianContact.trim() } : {}),
      };

      await updateDoc(doc(db, 'users', currentUser.uid), updates);
      onProfileUpdated({ ...currentUser, ...updates });
      showMessage('success', 'Profile saved successfully.');
    } catch (err: any) {
      showMessage('error', err?.message || 'Could not update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleRespondConnection = async (req: ConnectionRequest, decision: 'accepted' | 'rejected') => {
    try {
      await updateDoc(doc(db, 'connections', req.id), { status: decision });
      setPendingIncoming((prev) => prev.filter((item) => item.req.id !== req.id));

      if (decision === 'accepted') {
        await addDoc(collection(db, 'notifications'), {
          recipientUid: req.senderUid,
          senderUid: currentUser.uid,
          type: 'connection_accepted',
          message: `${currentUser.displayName} (@${currentUser.username}) accepted your connection request!`,
          read: false,
          createdAt: new Date().toISOString(),
        });
      }
      showMessage('success', `Connection request ${decision}.`);
    } catch (err: any) {
      showMessage('error', err?.message || 'Failed to update connection request.');
    }
  };

  const handleMarkNotificationRead = async (notifId: string) => {
    await updateDoc(doc(db, 'notifications', notifId), { read: true }).catch(() => {});
  };

  const handleMarkAllRead = async () => {
    const unread = notifications.filter((n) => !n.read);
    await Promise.all(unread.map((n) => updateDoc(doc(db, 'notifications', n.id), { read: true }).catch(() => {})));
  };

  const handleSaveSettings = async (next: UserSettingsData) => {
    setSettings(next);
    try {
      await setDoc(doc(db, 'userSettings', currentUser.uid), next);
      showMessage('success', 'Settings updated.');
    } catch (err: any) {
      showMessage('error', err?.message || 'Could not save settings.');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPass.length < 8) {
      showMessage('error', 'New password must be at least 8 characters.');
      return;
    }
    if (newPass !== confirmNewPass) {
      showMessage('error', 'New passwords do not match.');
      return;
    }

    setChangingPass(true);
    try {
      const privRef = doc(db, 'users', currentUser.uid, 'private', 'credentials');
      const privSnap = await getDoc(privRef);
      if (privSnap.exists()) {
        const creds = privSnap.data();
        if (creds.passwordHash && creds.passwordSalt) {
          const valid = await verifyPassword(currentPass, creds.passwordHash, creds.passwordSalt);
          if (!valid) {
            showMessage('error', 'Current password is incorrect.');
            setChangingPass(false);
            return;
          }
        }
      }

      const { hash, salt } = await hashPassword(newPass);
      await setDoc(
        privRef,
        {
          uid: currentUser.uid,
          passwordHash: hash,
          passwordSalt: salt,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );

      if (auth.currentUser) {
        try {
          await updatePassword(auth.currentUser, newPass);
        } catch {
          // Optional if EmailAuthProvider credential wasn't linked
        }
      }

      setCurrentPass('');
      setNewPass('');
      setConfirmNewPass('');
      showMessage('success', 'Account password updated securely.');
    } catch (err: any) {
      showMessage('error', mapFirebaseAuthError(err));
    } finally {
      setChangingPass(false);
    }
  };

  const handleUnblock = async (blockId: string) => {
    try {
      await deleteDoc(doc(db, 'blocks', blockId));
      setBlockedList((prev) => prev.filter((b) => b.blockId !== blockId));
      showMessage('success', 'User unblocked.');
    } catch (err: any) {
      showMessage('error', err?.message || 'Failed to unblock user.');
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmText !== 'DELETE') {
      showMessage('error', 'Type DELETE in uppercase to confirm permanent account deletion.');
      return;
    }
    if (!auth.currentUser) return;

    setDeletingAccount(true);
    try {
      const uid = currentUser.uid;
      const privSnap = await getDoc(doc(db, 'users', uid, 'private', 'credentials'));
      if (privSnap.exists() && privSnap.data().phoneNumber) {
        const pHash = await sha256Hex(privSnap.data().phoneNumber);
        await deleteDoc(doc(db, 'phoneRegistry', pHash)).catch(() => {});
      }
      const unameLower = (currentUser.usernameLower || currentUser.username).toLowerCase();
      await Promise.all([
        deleteDoc(doc(db, 'usernames', unameLower)).catch(() => {}),
        deleteDoc(doc(db, 'userSettings', uid)).catch(() => {}),
        deleteDoc(doc(db, 'users', uid, 'private', 'credentials')).catch(() => {}),
        deleteDoc(doc(db, 'users', uid)),
      ]);
      await deleteUser(auth.currentUser);
      onLoggedOut();
    } catch (err: any) {
      showMessage('error', mapFirebaseAuthError(err));
    } finally {
      setDeletingAccount(false);
    }
  };

  const handleLogout = async () => {
    try {
      await updateDoc(doc(db, 'users', currentUser.uid), { onlineStatus: false }).catch(() => {});
      await signOut(auth);
      onLoggedOut();
    } catch (err: any) {
      showMessage('error', err?.message || 'Logout failed.');
    }
  };

  const matchedCountryObj =
    COUNTRIES.find((c) => c.name === countryName) ||
    COUNTRIES.find((c) => c.dialCode === currentUser.countryCode) ||
    COUNTRIES[0];

  const unreadNotifCount = notifications.filter((n) => !n.read).length;

  return (
    <div className="space-y-6">
      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-purple-500/20 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('profile')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
              subTab === 'profile'
                ? 'bg-purple-600 text-white border-purple-400'
                : 'bg-[#100c1c] text-slate-300 border-purple-500/20 hover:border-purple-400/50'
            }`}
          >
            <UserIcon className="w-3.5 h-3.5" />
            <span>My Profile</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('requests')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
              subTab === 'requests'
                ? 'bg-purple-600 text-white border-purple-400'
                : 'bg-[#100c1c] text-slate-300 border-purple-500/20 hover:border-purple-400/50'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span>Requests ({pendingIncoming.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('notifications')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
              subTab === 'notifications'
                ? 'bg-purple-600 text-white border-purple-400'
                : 'bg-[#100c1c] text-slate-300 border-purple-500/20 hover:border-purple-400/50'
            }`}
          >
            <Bell className="w-3.5 h-3.5" />
            <span>Notifications {unreadNotifCount > 0 ? `(${unreadNotifCount})` : ''}</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('settings')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
              subTab === 'settings'
                ? 'bg-purple-600 text-white border-purple-400'
                : 'bg-[#100c1c] text-slate-300 border-purple-500/20 hover:border-purple-400/50'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Settings & Safety</span>
          </button>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          className="px-4 py-2 rounded-xl text-xs font-semibold bg-red-950/50 hover:bg-red-900/60 text-red-200 border border-red-500/35 flex items-center gap-1.5"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Logout</span>
        </button>
      </div>

      {banner && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between ${
            banner.type === 'success'
              ? 'bg-purple-950/70 border-purple-500/40 text-purple-200'
              : 'bg-red-950/70 border-red-500/40 text-red-200'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* TAB 1: PROFILE EDITOR */}
      {subTab === 'profile' && (
        <form
          onSubmit={handleSaveProfile}
          className="bg-[#100c1c] border border-purple-500/25 rounded-3xl p-6 sm:p-8 space-y-6"
        >
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-6 border-b border-purple-500/15 pb-6">
            <img
              src={avatar || PRESET_AVATARS[0]}
              alt={displayName}
              className="w-24 h-24 rounded-2xl object-cover border-2 border-purple-500/60"
              referrerPolicy="no-referrer"
            />
            <div className="space-y-3">
              <div>
                <h2 className="text-xl font-bold text-white">{currentUser.displayName}</h2>
                <p className="text-xs text-purple-300">
                  @{currentUser.username} · Age {currentUser.age} ·{' '}
                  {currentUser.accountMode === 'youth' ? 'Youth Mode (10–17)' : 'Adult Mode (18+)'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="px-3.5 py-2 bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold rounded-xl cursor-pointer inline-flex items-center gap-1.5">
                  <Camera className="w-3.5 h-3.5" />
                  <span>Upload Photo</span>
                  <input type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
                </label>
                {PRESET_AVATARS.map((preset, idx) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAvatar(preset)}
                    className={`w-8 h-8 rounded-lg overflow-hidden border ${
                      avatar === preset ? 'border-fuchsia-400' : 'border-purple-500/30 opacity-70 hover:opacity-100'
                    }`}
                  >
                    <img src={preset} alt={`Preset ${idx + 1}`} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-purple-200">Full Name</label>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full bg-[#090710] border border-purple-500/25 rounded-xl px-3.5 py-2.5 text-sm text-white"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-purple-200">Username</label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value.replace(/\s+/g, ''))}
                className="w-full bg-[#090710] border border-purple-500/25 rounded-xl px-3.5 py-2.5 text-sm text-white"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-purple-200">Country</label>
              <CountrySelector
                value={matchedCountryObj}
                onChange={(c) => setCountryName(c.name)}
                mode="country"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-purple-200">Online Presence</label>
              <button
                type="button"
                onClick={() => setOnlineStatus((s) => !s)}
                className="w-full bg-[#090710] border border-purple-500/25 rounded-xl px-3.5 py-2.5 text-sm text-left flex items-center justify-between"
              >
                <span className="text-slate-200">{onlineStatus ? 'Visible as Online' : 'Appear Offline'}</span>
                <span className={`w-2.5 h-2.5 rounded-full ${onlineStatus ? 'bg-emerald-400' : 'bg-slate-500'}`} />
              </button>
            </div>
          </div>

          {currentUser.accountMode === 'youth' && (
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-purple-200">Parent / Guardian Contact</label>
              <input
                type="text"
                value={guardianContact}
                onChange={(e) => setGuardianContact(e.target.value)}
                className="w-full bg-[#090710] border border-purple-500/25 rounded-xl px-3.5 py-2.5 text-sm text-white"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-purple-200">Biography</label>
            <textarea
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full bg-[#090710] border border-purple-500/25 rounded-xl p-3.5 text-sm text-white"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-purple-200">Interests (comma separated)</label>
            <input
              type="text"
              value={interestsText}
              onChange={(e) => setInterestsText(e.target.value)}
              placeholder="Music, Travel, Art, Photography"
              className="w-full bg-[#090710] border border-purple-500/25 rounded-xl px-3.5 py-2.5 text-sm text-white"
            />
          </div>

          <button
            type="submit"
            disabled={savingProfile}
            className="px-6 py-3 bg-gradient-to-r from-purple-600 to-fuchsia-600 text-white text-xs font-semibold rounded-xl shadow-lg hover:opacity-95 flex items-center gap-2"
          >
            {savingProfile && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>Save Profile Changes</span>
          </button>
        </form>
      )}

      {/* TAB 2: CONNECTION REQUESTS & ACCEPTED CONNECTIONS */}
      {subTab === 'requests' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-[#100c1c] border border-purple-500/25 rounded-3xl p-6 space-y-4">
            <h3 className="text-base font-bold text-white">Incoming Requests</h3>
            {loadingRequests ? (
              <Loader2 className="w-6 h-6 animate-spin text-purple-400" />
            ) : pendingIncoming.length === 0 ? (
              <p className="text-xs text-slate-400">No pending connection requests.</p>
            ) : (
              <div className="space-y-3">
                {pendingIncoming.map(({ req, user }) => (
                  <div
                    key={req.id}
                    className="p-3.5 rounded-2xl bg-[#090710] border border-purple-500/20 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={user?.avatar || PRESET_AVATARS[0]}
                        alt={user?.displayName || 'Member'}
                        className="w-11 h-11 rounded-xl object-cover"
                        referrerPolicy="no-referrer"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white truncate">
                          {user?.displayName || 'LOVE LINK Member'}
                        </p>
                        <p className="text-xs text-purple-300 truncate">
                          @{user?.username || 'member'} · {user?.country || ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleRespondConnection(req, 'accepted')}
                        className="p-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl"
                        title="Accept"
                      >
                        <Check className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRespondConnection(req, 'rejected')}
                        className="p-2 bg-red-950/70 hover:bg-red-800 text-red-200 rounded-xl"
                        title="Reject"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-[#100c1c] border border-purple-500/25 rounded-3xl p-6 space-y-4">
            <h3 className="text-base font-bold text-white">Your Connections ({acceptedConnections.length})</h3>
            {acceptedConnections.length === 0 ? (
              <p className="text-xs text-slate-400">Accept a request or discover people to connect.</p>
            ) : (
              <div className="space-y-3">
                {acceptedConnections.map((u) => (
                  <div
                    key={u.uid}
                    className="p-3.5 rounded-2xl bg-[#090710] border border-purple-500/20 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={u.avatar || PRESET_AVATARS[0]}
                        alt={u.displayName}
                        className="w-11 h-11 rounded-xl object-cover"
                        referrerPolicy="no-referrer"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white truncate">{u.displayName}</p>
                        <p className="text-xs text-slate-400 truncate">
                          @{u.username} · {u.onlineStatus ? 'Online' : 'Offline'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenChat(u.uid)}
                      className="px-3.5 py-2 bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold rounded-xl shrink-0"
                    >
                      Message
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: NOTIFICATIONS */}
      {subTab === 'notifications' && (
        <div className="bg-[#100c1c] border border-purple-500/25 rounded-3xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-white">Notifications</h3>
            {unreadNotifCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="text-xs text-purple-300 hover:text-white"
              >
                Mark all as read
              </button>
            )}
          </div>

          {notifications.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">No notifications yet.</p>
          ) : (
            <div className="space-y-2.5">
              {notifications.map((n) => (
                <div
                  key={n.id}
                  onClick={() => !n.read && handleMarkNotificationRead(n.id)}
                  className={`p-4 rounded-2xl border cursor-pointer transition-colors flex items-start justify-between gap-3 ${
                    n.read
                      ? 'bg-[#090710] border-purple-500/15 text-slate-400'
                      : 'bg-purple-950/40 border-purple-500/40 text-white'
                  }`}
                >
                  <div className="space-y-1">
                    <p className="text-xs font-medium">{n.message}</p>
                    <p className="text-[11px] text-slate-500">
                      {new Date(n.createdAt).toLocaleString()}
                    </p>
                  </div>
                  {!n.read && <span className="w-2 h-2 rounded-full bg-fuchsia-400 shrink-0 mt-1.5" />}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: SETTINGS, PRIVACY, PASSWORD, BLOCKED, YOUTH CONTROLS, DELETE */}
      {subTab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Privacy & Notification Preferences */}
          <div className="bg-[#100c1c] border border-purple-500/25 rounded-3xl p-6 space-y-5">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-purple-400" />
              <span>Privacy, Notifications & Age Safety</span>
            </h3>

            <div className="space-y-3 text-xs">
              {[
                { key: 'privacyProfileVisible', label: 'Show my profile in Discover People' },
                { key: 'notifyConnectionReqs', label: 'Notify me on new connection requests' },
                { key: 'notifyMessages', label: 'Notify me on new private messages' },
                { key: 'notifyLiveInvites', label: 'Notify me on LOVE LINK LIVE invitations' },
                { key: 'notifyRoomActivity', label: 'Notify me on Live Room activity' },
              ].map((item) => (
                <label
                  key={item.key}
                  className="flex items-center justify-between p-3 rounded-xl bg-[#090710] border border-purple-500/20 cursor-pointer"
                >
                  <span className="text-slate-200">{item.label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean((settings as any)[item.key])}
                    onChange={(e) =>
                      handleSaveSettings({ ...settings, [item.key]: e.target.checked })
                    }
                    className="w-4 h-4 accent-purple-600"
                  />
                </label>
              ))}

              {currentUser.accountMode === 'youth' && (
                <div className="p-4 rounded-2xl bg-violet-950/50 border border-violet-400/40 space-y-3">
                  <p className="text-xs font-bold text-violet-200">
                    Youth Mode Parental & Moderation Controls (Ages 10–17)
                  </p>
                  <label className="flex items-center justify-between text-slate-200 cursor-pointer">
                    <span>Strict Safety Content Filter</span>
                    <input
                      type="checkbox"
                      checked={settings.strictContentFilter}
                      onChange={(e) =>
                        handleSaveSettings({ ...settings, strictContentFilter: e.target.checked })
                      }
                      className="w-4 h-4 accent-purple-600"
                    />
                  </label>
                  <label className="flex items-center justify-between text-slate-200 cursor-pointer">
                    <span>Guardian Approval Notice Required</span>
                    <input
                      type="checkbox"
                      checked={settings.requireGuardianApproval}
                      onChange={(e) =>
                        handleSaveSettings({ ...settings, requireGuardianApproval: e.target.checked })
                      }
                      className="w-4 h-4 accent-purple-600"
                    />
                  </label>
                  <p className="text-[11px] text-violet-300">
                    Guardian Contact: {currentUser.guardianContact || 'Configured at signup'}
                  </p>
                </div>
              )}
            </div>

            {/* Blocked Users */}
            <div className="pt-4 border-t border-purple-500/20 space-y-3">
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <Ban className="w-4 h-4 text-red-400" />
                <span>Blocked Users ({blockedList.length})</span>
              </h4>
              {blockedList.length === 0 ? (
                <p className="text-xs text-slate-400">You have not blocked anyone.</p>
              ) : (
                <div className="space-y-2">
                  {blockedList.map((b) => (
                    <div
                      key={b.blockId}
                      className="p-3 rounded-xl bg-[#090710] border border-purple-500/20 flex items-center justify-between text-xs"
                    >
                      <span className="text-slate-200">
                        {b.user ? `${b.user.displayName} (@${b.user.username})` : b.blockedUid}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleUnblock(b.blockId)}
                        className="px-3 py-1 bg-purple-950 text-purple-200 rounded-lg hover:bg-purple-800"
                      >
                        Unblock
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Account Security, Change Password & Delete Account */}
          <div className="space-y-6">
            <form
              onSubmit={handleChangePassword}
              className="bg-[#100c1c] border border-purple-500/25 rounded-3xl p-6 space-y-4"
            >
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-purple-400" />
                <span>Account Security & Change Password</span>
              </h3>
              <p className="text-xs text-slate-400">
                Phone Verified: {currentUser.countryCode} ···{currentUser.phoneLast4} · Login Session Remembered
              </p>

              <input
                type="password"
                required
                value={currentPass}
                onChange={(e) => setCurrentPass(e.target.value)}
                placeholder="Current password"
                className="w-full bg-[#090710] border border-purple-500/25 rounded-xl px-3.5 py-2.5 text-xs text-white"
              />
              <input
                type="password"
                required
                minLength={8}
                value={newPass}
                onChange={(e) => setNewPass(e.target.value)}
                placeholder="New password (min 8 characters)"
                className="w-full bg-[#090710] border border-purple-500/25 rounded-xl px-3.5 py-2.5 text-xs text-white"
              />
              <input
                type="password"
                required
                minLength={8}
                value={confirmNewPass}
                onChange={(e) => setConfirmNewPass(e.target.value)}
                placeholder="Confirm new password"
                className="w-full bg-[#090710] border border-purple-500/25 rounded-xl px-3.5 py-2.5 text-xs text-white"
              />
              <button
                type="submit"
                disabled={changingPass}
                className="px-5 py-2.5 bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold rounded-xl flex items-center gap-2"
              >
                {changingPass && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Update Password</span>
              </button>
            </form>

            {/* Delete Account */}
            <div className="bg-red-950/20 border border-red-500/35 rounded-3xl p-6 space-y-3">
              <h3 className="text-base font-bold text-red-300 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" />
                <span>Delete Account Permanently</span>
              </h3>
              <p className="text-xs text-slate-300">
                This permanently removes your profile, settings, and phone registration. Type{' '}
                <span className="font-mono font-bold text-red-300">DELETE</span> to confirm.
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder="Type DELETE"
                  className="flex-1 bg-[#090710] border border-red-500/35 rounded-xl px-3.5 py-2 text-xs text-white"
                />
                <button
                  type="button"
                  disabled={deletingAccount}
                  onClick={handleDeleteAccount}
                  className="px-4 py-2 bg-red-600 hover:bg-red-500 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5"
                >
                  {deletingAccount ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                  <span>Delete</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
