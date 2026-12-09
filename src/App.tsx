import React, { useState, useEffect } from 'react';
import {
  Compass, MessageCircle, Radio, Sparkles, User as UserIcon,
  Bell, ShieldCheck, ShieldAlert, LogOut, Loader2
} from 'lucide-react';
import {
  auth, db, onAuthStateChanged, signOut, doc, getDoc, updateDoc,
  collection, query, where, limit, onSnapshot, FirebaseUser, handleFirestoreError, OperationType
} from './firebase';
import { UserProfile, AppNotification } from './types';
import { LoveLinkLogo } from './components/LoveLinkLogo';
import { WelcomeAuthView } from './components/WelcomeAuthView';
import { DiscoverPage } from './components/DiscoverPage';
import { MessagesPage } from './components/MessagesPage';
import { LiveRoomsPage } from './components/LiveRoomsPage';
import { ProfileSettingsPage } from './components/ProfileSettingsPage';
import { MatchmakerPage } from './components/MatchmakerPage';
import { AdminDashboard } from './components/AdminDashboard';
import { resolveAssetUrl } from './utils/assets';

type AppTab = 'discover' | 'messages' | 'live' | 'matchmaker' | 'profile' | 'admin';

export default function App() {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<AppTab>('discover');
  const [profileSubTab, setProfileSubTab] = useState<'profile' | 'requests' | 'notifications' | 'settings'>('profile');
  const [chatPartnerUid, setChatPartnerUid] = useState<string | null>(null);

  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);

  // Persistent Firebase Session Listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setUserProfile(null);
        setNotifications([]);
        setAuthLoading(false);
        return;
      }

      try {
        const snap = await getDoc(doc(db, 'users', user.uid));
        if (snap.exists()) {
          const data = snap.data() as UserProfile;
          if (data.isSuspended) {
            setUserProfile({ ...data, uid: data.uid || user.uid, id: snap.id });
          } else {
            setUserProfile({ ...data, uid: data.uid || user.uid, id: snap.id });
            updateDoc(doc(db, 'users', user.uid), { onlineStatus: true }).catch(() => {});
          }
        } else {
          // Leave userProfile null while WelcomeAuthView completes OTP signup & profile write
          setUserProfile(null);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
      } finally {
        setAuthLoading(false);
      }
    });

    return () => unsubscribe();
  }, []);

  // Live Notifications Listener
  useEffect(() => {
    if (!userProfile?.uid) return;
    const notifQuery = query(
      collection(db, 'notifications'),
      where('recipientUid', '==', userProfile.uid),
      limit(50)
    );
    const unsubscribe = onSnapshot(
      notifQuery,
      (snap) => {
        const list: AppNotification[] = [];
        snap.forEach((d) => {
          const data = d.data() as Omit<AppNotification, 'id'>;
          list.push({ ...data, id: d.id });
        });
        list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        setNotifications(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
    );

    return () => unsubscribe();
  }, [userProfile?.uid]);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#06050a] text-slate-100 flex flex-col items-center justify-center gap-4">
        <LoveLinkLogo size="md" />
        <Loader2 className="w-7 h-7 text-purple-400 animate-spin" />
      </div>
    );
  }

  // Unauthenticated or mid-registration Gate -> Welcome & Phone Auth Experience
  if (!userProfile) {
    return (
      <WelcomeAuthView
        onAuthComplete={(profile) => {
          setUserProfile(profile);
          setActiveTab('discover');
        }}
      />
    );
  }

  // Suspended Account Guard
  if (userProfile.isSuspended) {
    return (
      <div className="min-h-screen bg-[#06050a] text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#100c1c] border border-red-500/40 rounded-3xl p-8 text-center space-y-4">
          <ShieldAlert className="w-12 h-12 text-red-400 mx-auto" />
          <h2 className="text-xl font-bold text-white">Account Suspended</h2>
          <p className="text-xs text-slate-300 leading-relaxed">
            Your LOVE LINK account has been suspended by platform moderation due to safety or community policy violations.
          </p>
          <button
            type="button"
            onClick={async () => {
              await signOut(auth);
              setUserProfile(null);
            }}
            className="w-full py-2.5 bg-red-600 hover:bg-red-500 text-white text-xs font-semibold rounded-xl"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  const isAuthorizedAdmin =
    userProfile.role === 'admin' || firebaseUser?.email === 'dibalamedia56@gmail.com';
  const unreadNotifsCount = notifications.filter((n) => !n.read).length;

  const openProfileSubTab = (sub: 'profile' | 'requests' | 'notifications' | 'settings') => {
    setProfileSubTab(sub);
    setActiveTab('profile');
  };

  return (
    <div className="min-h-screen bg-[#06050a] text-slate-100 pb-20 md:pb-8 flex flex-col">
      {/* Top Bar (Strict 3-Zone Contract) */}
      <header className="sticky top-0 z-40 backdrop-blur-xl bg-[#06050a]/90 border-b border-purple-500/20 px-4 sm:px-6 py-3">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          {/* Left Zone: Logo */}
          <button
            type="button"
            onClick={() => setActiveTab('discover')}
            className="focus:outline-none whitespace-nowrap shrink-0"
          >
            <LoveLinkLogo size="sm" />
          </button>

          {/* Center Zone: Primary Single-Row Navigation */}
          <nav className="hidden md:flex items-center gap-5 text-xs font-semibold text-slate-300">
            <button
              type="button"
              onClick={() => setActiveTab('discover')}
              className={`flex items-center gap-1.5 py-1.5 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'discover' ? 'text-purple-300' : 'hover:text-white'
              }`}
            >
              <Compass className="w-4 h-4" />
              <span>Discover</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('messages')}
              className={`flex items-center gap-1.5 py-1.5 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'messages' ? 'text-purple-300' : 'hover:text-white'
              }`}
            >
              <MessageCircle className="w-4 h-4" />
              <span>Messages</span>
              {unreadMessagesCount > 0 && (
                <span className="px-1.5 py-0.5 text-[10px] bg-fuchsia-600 text-white rounded-md">
                  {unreadMessagesCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('live')}
              className={`flex items-center gap-1.5 py-1.5 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'live' ? 'text-purple-300' : 'hover:text-white'
              }`}
            >
              <Radio className="w-4 h-4" />
              <span>LOVE LINK LIVE</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('matchmaker')}
              className={`flex items-center gap-1.5 py-1.5 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'matchmaker' ? 'text-purple-300' : 'hover:text-white'
              }`}
            >
              <Sparkles className="w-4 h-4" />
              <span>{userProfile.accountMode === 'youth' ? 'Youth Safety' : 'AI Match'}</span>
            </button>

            {isAuthorizedAdmin && (
              <button
                type="button"
                onClick={() => setActiveTab('admin')}
                className={`flex items-center gap-1.5 py-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'admin' ? 'text-fuchsia-300' : 'hover:text-white'
                }`}
              >
                <ShieldAlert className="w-4 h-4" />
                <span>Admin</span>
              </button>
            )}
          </nav>

          {/* Right Zone: Age Mode, Notifications, Profile & Logout */}
          <div className="flex items-center gap-2.5 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#120d22] border border-purple-500/25 text-[11px] font-medium text-purple-200 whitespace-nowrap shrink-0">
              <ShieldCheck className="w-3.5 h-3.5 text-purple-400" />
              <span>{userProfile.accountMode === 'youth' ? 'Youth Mode (10–17)' : 'Adult Mode (18+)'}</span>
            </span>

            <button
              type="button"
              onClick={() => openProfileSubTab('notifications')}
              aria-label="Notifications"
              className="relative p-2 rounded-xl bg-[#120d22] border border-purple-500/25 text-slate-200 hover:border-purple-400/60"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifsCount > 0 && (
                <span className="absolute -top-1 -right-1 px-1.5 py-0.5 text-[10px] font-bold bg-fuchsia-600 text-white rounded-md leading-none">
                  {unreadNotifsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => openProfileSubTab('profile')}
              className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl border transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'profile'
                  ? 'bg-purple-950/70 border-purple-400 text-white'
                  : 'bg-[#120d22] border-purple-500/25 text-slate-200 hover:border-purple-400/60'
              }`}
            >
              <img
                src={resolveAssetUrl(userProfile.avatar)}
                alt={userProfile.displayName}
                className="w-6 h-6 rounded-lg object-cover"
                referrerPolicy="no-referrer"
              />
              <span className="hidden sm:inline text-xs font-semibold max-w-[110px] truncate">
                {userProfile.displayName}
              </span>
            </button>

            <button
              type="button"
              onClick={async () => {
                await updateDoc(doc(db, 'users', userProfile.uid), { onlineStatus: false }).catch(() => {});
                await signOut(auth);
                setUserProfile(null);
              }}
              aria-label="Logout"
              className="p-2 rounded-xl bg-[#120d22] border border-purple-500/25 text-slate-300 hover:text-red-300 hover:border-red-500/40"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Page View */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {activeTab === 'discover' && (
          <DiscoverPage
            currentUser={userProfile}
            onOpenChat={(targetUid) => {
              setChatPartnerUid(targetUid);
              setActiveTab('messages');
            }}
          />
        )}

        {activeTab === 'messages' && (
          <MessagesPage
            currentUser={userProfile}
            initialPartnerUid={chatPartnerUid}
            onUnreadCountChange={setUnreadMessagesCount}
          />
        )}

        {activeTab === 'live' && <LiveRoomsPage currentUser={userProfile} />}

        {activeTab === 'matchmaker' && (
          <MatchmakerPage
            currentUser={userProfile}
            onNavigateDiscover={() => setActiveTab('discover')}
          />
        )}

        {activeTab === 'profile' && (
          <ProfileSettingsPage
            currentUser={userProfile}
            notifications={notifications}
            initialSubTab={profileSubTab}
            onProfileUpdated={setUserProfile}
            onLoggedOut={() => {
              setUserProfile(null);
              setFirebaseUser(null);
            }}
            onOpenChat={(targetUid) => {
              setChatPartnerUid(targetUid);
              setActiveTab('messages');
            }}
          />
        )}

        {activeTab === 'admin' && (
          <AdminDashboard currentUser={userProfile} isAuthorizedAdmin={isAuthorizedAdmin} />
        )}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[#08060e]/95 backdrop-blur-xl border-t border-purple-500/25 px-2 py-2 flex items-center justify-around">
        <button
          type="button"
          onClick={() => setActiveTab('discover')}
          className={`flex flex-col items-center gap-1 px-2 py-1 text-[11px] ${
            activeTab === 'discover' ? 'text-purple-300 font-semibold' : 'text-slate-400'
          }`}
        >
          <Compass className="w-4 h-4" />
          <span>Discover</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('messages')}
          className={`flex flex-col items-center gap-1 px-2 py-1 text-[11px] relative ${
            activeTab === 'messages' ? 'text-purple-300 font-semibold' : 'text-slate-400'
          }`}
        >
          <MessageCircle className="w-4 h-4" />
          <span>Chat</span>
          {unreadMessagesCount > 0 && (
            <span className="absolute top-0 right-1 w-2 h-2 rounded-full bg-fuchsia-500" />
          )}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('live')}
          className={`flex flex-col items-center gap-1 px-2 py-1 text-[11px] ${
            activeTab === 'live' ? 'text-purple-300 font-semibold' : 'text-slate-400'
          }`}
        >
          <Radio className="w-4 h-4" />
          <span>LIVE</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('matchmaker')}
          className={`flex flex-col items-center gap-1 px-2 py-1 text-[11px] ${
            activeTab === 'matchmaker' ? 'text-purple-300 font-semibold' : 'text-slate-400'
          }`}
        >
          <Sparkles className="w-4 h-4" />
          <span>{userProfile.accountMode === 'youth' ? 'Safety' : 'Match'}</span>
        </button>
        <button
          type="button"
          onClick={() => openProfileSubTab('profile')}
          className={`flex flex-col items-center gap-1 px-2 py-1 text-[11px] ${
            activeTab === 'profile' ? 'text-purple-300 font-semibold' : 'text-slate-400'
          }`}
        >
          <UserIcon className="w-4 h-4" />
          <span>Profile</span>
        </button>
      </nav>
    </div>
  );
}
