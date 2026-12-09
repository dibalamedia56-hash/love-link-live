import React, { useState, useEffect, useRef } from 'react';
import {
  MessageCircle, Send, ShieldCheck, Ban, Flag, Loader2, Smile, X
} from 'lucide-react';
import {
  db, collection, query, where, limit, getDocs, addDoc, updateDoc, doc, onSnapshot,
  handleFirestoreError, OperationType
} from '../firebase';
import { UserProfile, ConnectionRequest, MessageItem } from '../types';
import { filterYouthContent } from '../utils/crypto';

interface MessagesPageProps {
  currentUser: UserProfile;
  initialPartnerUid?: string | null;
  onUnreadCountChange?: (count: number) => void;
}

const QUICK_REACTIONS = ['💜', '😂', '👍', '🔥', '👏'];

export const MessagesPage: React.FC<MessagesPageProps> = ({
  currentUser,
  initialPartnerUid,
  onUnreadCountChange,
}) => {
  const [partners, setPartners] = useState<UserProfile[]>([]);
  const [selectedPartnerUid, setSelectedPartnerUid] = useState<string | null>(initialPartnerUid || null);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [messageInput, setMessageInput] = useState('');
  const [loadingPartners, setLoadingPartners] = useState(true);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [reactionTargetId, setReactionTargetId] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Harassment or inappropriate messages');

  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialPartnerUid) {
      setSelectedPartnerUid(initialPartnerUid);
    }
  }, [initialPartnerUid]);

  // Load connected partners only (accepted connections + not blocked + same accountMode)
  useEffect(() => {
    let active = true;
    const loadConnectedPartners = async () => {
      setLoadingPartners(true);
      try {
        const [sentSnap, recvSnap, blocksSnap, usersSnap] = await Promise.all([
          getDocs(query(collection(db, 'connections'), where('senderUid', '==', currentUser.uid))),
          getDocs(query(collection(db, 'connections'), where('receiverUid', '==', currentUser.uid))),
          getDocs(query(collection(db, 'blocks'), where('blockerUid', '==', currentUser.uid))),
          getDocs(query(collection(db, 'users'), where('accountMode', '==', currentUser.accountMode), limit(100))),
        ]);

        if (!active) return;

        const blockedSet = new Set<string>();
        blocksSnap.forEach((d) => blockedSet.add(d.data().blockedUid));

        const connectedUids = new Set<string>();
        sentSnap.forEach((d) => {
          const c = d.data() as ConnectionRequest;
          if (c.status === 'accepted') connectedUids.add(c.receiverUid);
        });
        recvSnap.forEach((d) => {
          const c = d.data() as ConnectionRequest;
          if (c.status === 'accepted') connectedUids.add(c.senderUid);
        });

        const matchedUsers: UserProfile[] = [];
        usersSnap.forEach((d) => {
          const u = d.data() as UserProfile;
          const uid = u.uid || d.id;
          if (uid !== currentUser.uid && connectedUids.has(uid) && !blockedSet.has(uid) && !u.isSuspended) {
            matchedUsers.push({ ...u, uid, id: d.id });
          }
        });

        setPartners(matchedUsers);
        if (!selectedPartnerUid && matchedUsers.length > 0) {
          setSelectedPartnerUid(matchedUsers[0].uid);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'connections');
      } finally {
        if (active) setLoadingPartners(false);
      }
    };

    loadConnectedPartners();
    return () => {
      active = false;
    };
  }, [currentUser.uid, currentUser.accountMode]);

  // Real-time Firestore listener for sent & received messages (scoped for firestore.rules)
  useEffect(() => {
    const sentMap = new Map<string, MessageItem>();
    const recvMap = new Map<string, MessageItem>();

    const syncMerged = () => {
      const merged = new Map<string, MessageItem>([...sentMap, ...recvMap]);
      const list = Array.from(merged.values()).sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      );
      setMessages(list);
      const unread = list.filter((m) => m.receiverUid === currentUser.uid && !m.read).length;
      onUnreadCountChange?.(unread);
    };

    const qSent = query(collection(db, 'messages'), where('senderUid', '==', currentUser.uid), limit(100));
    const qRecv = query(collection(db, 'messages'), where('receiverUid', '==', currentUser.uid), limit(100));

    const unsubSent = onSnapshot(
      qSent,
      (snap) => {
        sentMap.clear();
        snap.forEach((d) => {
          const data = d.data() as Omit<MessageItem, 'id'>;
          sentMap.set(d.id, { ...data, id: d.id });
        });
        syncMerged();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'messages')
    );

    const unsubRecv = onSnapshot(
      qRecv,
      (snap) => {
        recvMap.clear();
        snap.forEach((d) => {
          const data = d.data() as Omit<MessageItem, 'id'>;
          recvMap.set(d.id, { ...data, id: d.id });
        });
        syncMerged();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'messages')
    );

    return () => {
      unsubSent();
      unsubRecv();
    };
  }, [currentUser.uid, onUnreadCountChange]);

  const activePartner = partners.find((p) => p.uid === selectedPartnerUid) || null;
  const activeConversationId = activePartner
    ? [currentUser.uid, activePartner.uid].sort().join('_')
    : null;

  const activeMessages = activeConversationId
    ? messages.filter((m) => m.conversationId === activeConversationId)
    : [];

  // Mark incoming unread messages in active conversation as read
  useEffect(() => {
    if (!activePartner) return;
    const unreadIncoming = activeMessages.filter(
      (m) => m.id && m.senderUid === activePartner.uid && m.receiverUid === currentUser.uid && !m.read
    );
    unreadIncoming.forEach((m) => {
      if (m.id) {
        updateDoc(doc(db, 'messages', m.id), { read: true }).catch(() => {});
      }
    });
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activePartner?.uid, activeMessages.length]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!activePartner || !activeConversationId) return;

    const trimmed = messageInput.trim();
    if (!trimmed) return;
    if (trimmed.length > 1000) {
      setErrorMsg('Message must be 1000 characters or fewer.');
      return;
    }

    if (currentUser.accountMode === 'youth') {
      const check = filterYouthContent(trimmed);
      if (!check.safe) {
        setErrorMsg(check.reason || 'Message blocked by Youth Mode safety filter.');
        return;
      }
    }

    setSending(true);
    try {
      const nowIso = new Date().toISOString();
      await addDoc(collection(db, 'messages'), {
        conversationId: activeConversationId,
        senderUid: currentUser.uid,
        receiverUid: activePartner.uid,
        text: trimmed,
        reactions: [],
        read: false,
        createdAt: nowIso,
      });

      await addDoc(collection(db, 'notifications'), {
        recipientUid: activePartner.uid,
        senderUid: currentUser.uid,
        type: 'new_message',
        message: `New message from ${currentUser.displayName}: "${trimmed.slice(0, 48)}"`,
        read: false,
        createdAt: nowIso,
      });

      setMessageInput('');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleToggleReaction = async (msg: MessageItem, emoji: string) => {
    if (!msg.id) return;
    try {
      const current = msg.reactions || [];
      const next = current.includes(emoji)
        ? current.filter((r) => r !== emoji)
        : [...current, emoji];
      await updateDoc(doc(db, 'messages', msg.id), { reactions: next });
      setReactionTargetId(null);
    } catch {
      // Ignore transient update failure
    }
  };

  const handleBlockPartner = async () => {
    if (!activePartner) return;
    try {
      await addDoc(collection(db, 'blocks'), {
        blockerUid: currentUser.uid,
        blockedUid: activePartner.uid,
        createdAt: new Date().toISOString(),
      });
      setPartners((prev) => prev.filter((p) => p.uid !== activePartner.uid));
      setSelectedPartnerUid(null);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not block user.');
    }
  };

  const handleReportPartner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePartner) return;
    try {
      await addDoc(collection(db, 'reports'), {
        reporterUid: currentUser.uid,
        reportedUid: activePartner.uid,
        reason: reportReason.trim(),
        status: 'pending',
        createdAt: new Date().toISOString(),
      });
      setReportOpen(false);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not submit report.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Private Messages</h1>
          <p className="text-xs text-slate-400">
            Real-time 1-to-1 encrypted Firestore chat with your accepted connections.
          </p>
        </div>
        {currentUser.accountMode === 'youth' && (
          <div className="hidden sm:flex items-center gap-1.5 text-xs text-purple-300 bg-purple-950/60 border border-purple-500/30 px-3 py-1.5 rounded-xl">
            <ShieldCheck className="w-4 h-4" />
            <span>Youth Safety Filter Active</span>
          </div>
        )}
      </div>

      {loadingPartners ? (
        <div className="py-20 flex flex-col items-center justify-center gap-3 text-purple-300">
          <Loader2 className="w-8 h-8 animate-spin" />
          <span className="text-xs text-slate-400">Loading your conversations...</span>
        </div>
      ) : partners.length === 0 ? (
        <div className="py-16 text-center space-y-3 bg-[#100c1c] rounded-3xl border border-purple-500/20 px-6">
          <MessageCircle className="w-12 h-12 text-purple-500/40 mx-auto" />
          <h3 className="text-lg font-bold text-white">No connected conversations yet</h3>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            For community safety, only accepted connections can message each other. Send or accept a connection request in Discover People or Profile Settings first.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 h-[620px]">
          {/* Conversations List */}
          <div className="lg:col-span-4 bg-[#100c1c] border border-purple-500/20 rounded-2xl overflow-y-auto p-3 space-y-2">
            <p className="text-xs font-semibold text-purple-300 px-2 py-1">Connected Members</p>
            {partners.map((partner) => {
              const convId = [currentUser.uid, partner.uid].sort().join('_');
              const convMsgs = messages.filter((m) => m.conversationId === convId);
              const lastMsg = convMsgs[convMsgs.length - 1];
              const unreadCount = convMsgs.filter(
                (m) => m.senderUid === partner.uid && m.receiverUid === currentUser.uid && !m.read
              ).length;
              const isSelected = partner.uid === selectedPartnerUid;

              return (
                <button
                  key={partner.uid}
                  type="button"
                  onClick={() => setSelectedPartnerUid(partner.uid)}
                  className={`w-full text-left p-3 rounded-xl flex items-center gap-3 transition-colors border ${
                    isSelected
                      ? 'bg-purple-950/60 border-purple-500/50'
                      : 'bg-[#090710] border-purple-500/10 hover:border-purple-500/30'
                  }`}
                >
                  <div className="relative shrink-0">
                    <img
                      src={partner.avatar || '/src/assets/images/profile_avatar_1_1796823338867.jpg'}
                      alt={partner.displayName}
                      className="w-11 h-11 rounded-xl object-cover"
                      referrerPolicy="no-referrer"
                    />
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[#090710] ${
                        partner.onlineStatus ? 'bg-emerald-400' : 'bg-slate-500'
                      }`}
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-white truncate">{partner.displayName}</span>
                      {unreadCount > 0 && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold bg-fuchsia-600 text-white rounded-md">
                          {unreadCount}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 truncate">
                      {lastMsg ? lastMsg.text : `@${partner.username}`}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Active Chat Pane */}
          <div className="lg:col-span-8 bg-[#100c1c] border border-purple-500/20 rounded-2xl flex flex-col overflow-hidden">
            {activePartner ? (
              <>
                <div className="px-5 py-3.5 border-b border-purple-500/20 flex items-center justify-between gap-3 bg-[#090710]">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={activePartner.avatar || '/src/assets/images/profile_avatar_1_1796823338867.jpg'}
                      alt={activePartner.displayName}
                      className="w-10 h-10 rounded-xl object-cover"
                      referrerPolicy="no-referrer"
                    />
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-white truncate">{activePartner.displayName}</h3>
                      <p className="text-[11px] text-slate-400">
                        @{activePartner.username} · {activePartner.onlineStatus ? 'Online' : 'Offline'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleBlockPartner}
                      className="px-2.5 py-1.5 text-xs bg-[#161126] hover:bg-red-950/60 text-slate-300 hover:text-red-200 rounded-lg border border-purple-500/20 flex items-center gap-1"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>Block</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setReportOpen(true)}
                      className="px-2.5 py-1.5 text-xs bg-[#161126] hover:bg-amber-950/60 text-slate-300 hover:text-amber-200 rounded-lg border border-purple-500/20 flex items-center gap-1"
                    >
                      <Flag className="w-3.5 h-3.5" />
                      <span>Report</span>
                    </button>
                  </div>
                </div>

                {/* Messages History */}
                <div className="flex-1 overflow-y-auto p-5 space-y-3">
                  {activeMessages.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center text-slate-500 text-xs">
                      <p>Start the conversation with {activePartner.displayName}.</p>
                    </div>
                  ) : (
                    activeMessages.map((msg) => {
                      const isMine = msg.senderUid === currentUser.uid;
                      return (
                        <div key={msg.id} className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                          <div className="group relative max-w-[78%]">
                            <div
                              className={`px-4 py-2.5 rounded-2xl text-sm leading-relaxed ${
                                isMine
                                  ? 'bg-gradient-to-r from-purple-600 to-fuchsia-600 text-white rounded-br-sm'
                                  : 'bg-[#1a142d] text-slate-100 border border-purple-500/25 rounded-bl-sm'
                              }`}
                            >
                              {msg.text}
                            </div>

                            <button
                              type="button"
                              onClick={() => setReactionTargetId(reactionTargetId === msg.id ? null : msg.id || null)}
                              aria-label="React to message"
                              className="mt-1 text-[11px] text-slate-500 hover:text-purple-300 inline-flex items-center gap-1"
                            >
                              <Smile className="w-3 h-3" />
                              <span>
                                {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </span>
                            </button>

                            {msg.reactions && msg.reactions.length > 0 && (
                              <div className="flex gap-1 mt-1">
                                {msg.reactions.map((emoji) => (
                                  <button
                                    key={emoji}
                                    type="button"
                                    onClick={() => handleToggleReaction(msg, emoji)}
                                    className="px-1.5 py-0.5 text-xs bg-[#090710] border border-purple-500/30 rounded-md"
                                  >
                                    {emoji}
                                  </button>
                                ))}
                              </div>
                            )}

                            {reactionTargetId === msg.id && (
                              <div className="mt-1 p-1.5 bg-[#090710] border border-purple-500/35 rounded-xl inline-flex gap-1 shadow-xl">
                                {QUICK_REACTIONS.map((emoji) => (
                                  <button
                                    key={emoji}
                                    type="button"
                                    onClick={() => handleToggleReaction(msg, emoji)}
                                    className="px-1.5 py-0.5 hover:bg-purple-900/50 rounded text-sm"
                                  >
                                    {emoji}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={bottomRef} />
                </div>

                {errorMsg && (
                  <div className="px-4 py-2 bg-red-950/70 border-t border-red-500/30 text-xs text-red-200 flex items-center justify-between">
                    <span>{errorMsg}</span>
                    <button type="button" onClick={() => setErrorMsg('')}>
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                <form onSubmit={handleSendMessage} className="p-3.5 border-t border-purple-500/20 bg-[#090710] flex gap-2">
                  <input
                    type="text"
                    value={messageInput}
                    onChange={(e) => setMessageInput(e.target.value)}
                    placeholder={`Message ${activePartner.displayName}...`}
                    className="flex-1 bg-[#120e20] border border-purple-500/25 focus:border-purple-400 focus:outline-none rounded-xl px-4 py-2.5 text-sm text-white"
                  />
                  <button
                    type="submit"
                    disabled={sending || !messageInput.trim()}
                    className="px-4 py-2.5 bg-gradient-to-r from-purple-600 to-fuchsia-600 text-white text-xs font-semibold rounded-xl hover:opacity-95 disabled:opacity-50 flex items-center gap-1.5 shrink-0"
                  >
                    {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    <span>Send</span>
                  </button>
                </form>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-xs text-slate-400">
                Select a conversation on the left to start chatting.
              </div>
            )}
          </div>
        </div>
      )}

      {reportOpen && activePartner && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <form
            onSubmit={handleReportPartner}
            className="bg-[#100c1c] border border-purple-500/30 rounded-3xl max-w-md w-full p-6 space-y-4"
          >
            <h3 className="text-lg font-bold text-white">Report @{activePartner.username}</h3>
            <textarea
              rows={3}
              required
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="w-full bg-[#090710] border border-purple-500/30 rounded-xl p-3 text-xs text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportOpen(false)}
                className="px-4 py-2 text-xs text-slate-300 bg-[#161126] rounded-xl"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-red-600 rounded-xl"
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
