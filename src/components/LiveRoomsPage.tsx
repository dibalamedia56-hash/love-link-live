import React, { useState, useEffect, useRef } from 'react';
import {
  Radio, Video, VideoOff, Mic, MicOff, Users, Lock, Globe,
  Plus, LogOut, Send, ShieldCheck, UserX, VolumeX,
  Power, Loader2, X
} from 'lucide-react';
import { Room, RoomEvent, Track, RemoteParticipant, RemoteTrackPublication, RemoteTrack } from 'livekit-client';
import {
  auth, db, collection, query, where, limit, onSnapshot, addDoc, updateDoc, deleteDoc, doc,
  handleFirestoreError, OperationType
} from '../firebase';
import { UserProfile, LiveRoomSession, LiveParticipant } from '../types';
import { filterYouthContent, sha256Hex } from '../utils/crypto';
import { ASSET_IMAGES, resolveAssetUrl, apiUrl } from '../utils/assets';

interface LiveRoomsPageProps {
  currentUser: UserProfile;
}

interface LiveComment {
  id: string;
  senderUid: string;
  senderName: string;
  text: string;
  createdAt: string;
}

interface LiveReaction {
  id: string;
  emoji: string;
  senderName: string;
  createdAt: string;
}

interface LiveRoomDoc extends LiveRoomSession {
  recentComments?: LiveComment[];
  recentReactions?: LiveReaction[];
}

const LIVE_EMOJIS = ['💜', '🔥', '👏', '😂', '✨', '🎉'];

export const LiveRoomsPage: React.FC<LiveRoomsPageProps> = ({ currentUser }) => {
  const [rooms, setRooms] = useState<LiveRoomDoc[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);

  // Create Room Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newType, setNewType] = useState<'host' | 'group'>('group');
  const [newCategory, setNewCategory] = useState(
    currentUser.accountMode === 'youth' ? 'Music & Art' : 'Social & Chill'
  );
  const [isPrivate, setIsPrivate] = useState(false);
  const [newPasscode, setNewPasscode] = useState('');
  const [creating, setCreating] = useState(false);

  // Passcode Join Prompt
  const [passcodePromptRoom, setPasscodePromptRoom] = useState<LiveRoomDoc | null>(null);
  const [enteredPasscode, setEnteredPasscode] = useState('');

  // WebRTC & LiveKit Media State
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [livekitStatus, setLivekitStatus] = useState<'idle' | 'connecting' | 'connected' | 'unconfigured'>('idle');
  const [mediaError, setMediaError] = useState('');
  const [commentText, setCommentText] = useState('');
  const [remoteTracks, setRemoteTracks] = useState<Record<string, MediaStream>>({});

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const roomClientRef = useRef<Room | null>(null);

  const categoryOptions =
    currentUser.accountMode === 'youth'
      ? ['Study & Homework', 'Music & Art', 'Gaming & Hobbies', 'Social Hangout']
      : ['Social & Chill', 'Dating & Romance', 'Music & Talent', 'Q&A Live'];

  // Scoped Firestore real-time listener matching Youth vs Adult isolation
  useEffect(() => {
    const roomsQuery = query(
      collection(db, 'liveRooms'),
      where('audienceMode', '==', currentUser.accountMode),
      limit(30)
    );

    const unsubscribe = onSnapshot(
      roomsQuery,
      (snap) => {
        const list: LiveRoomDoc[] = [];
        snap.forEach((d) => {
          const data = d.data() as Omit<LiveRoomDoc, 'id'>;
          list.push({ ...data, id: d.id });
        });
        list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        setRooms(list);
        setLoadingRooms(false);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'liveRooms')
    );

    return () => unsubscribe();
  }, [currentUser.accountMode]);

  const activeRoom = rooms.find((r) => r.id === activeRoomId) || null;

  // Cleanup local stream & LiveKit connection on leave or unmount
  const stopMediaConnections = () => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
    }
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }
    if (roomClientRef.current) {
      roomClientRef.current.disconnect();
      roomClientRef.current = null;
    }
    setRemoteTracks({});
    setLivekitStatus('idle');
  };

  useEffect(() => {
    return () => {
      stopMediaConnections();
    };
  }, []);

  // Re-attach local camera stream when localVideoRef mounts/toggles
  useEffect(() => {
    if (localVideoRef.current && localStreamRef.current && localVideoRef.current.srcObject !== localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
    }
  }, [activeRoomId, camOn]);

  // If host ended room or removed current user remotely, exit cleanly
  useEffect(() => {
    if (!activeRoomId) return;
    if (!loadingRooms && !activeRoom) {
      stopMediaConnections();
      setActiveRoomId(null);
      setMediaError('This Live Room has ended.');
      return;
    }
    if (activeRoom) {
      const me = activeRoom.participants.find((p) => p.uid === currentUser.uid);
      if (!me) {
        stopMediaConnections();
        setActiveRoomId(null);
        setMediaError('You were removed from the Live Room by the host.');
      } else if (me.isMuted && micOn) {
        setMicOn(false);
        localStreamRef.current?.getAudioTracks().forEach((t) => {
          t.enabled = false;
        });
        roomClientRef.current?.localParticipant.setMicrophoneEnabled(false).catch(() => {});
      }
    }
  }, [activeRoom, activeRoomId, loadingRooms, currentUser.uid]);

  // Attach local WebRTC stream & connect LiveKit Cloud via authenticated backend token
  const startRoomMedia = async (roomDoc: LiveRoomDoc, publishVideo: boolean) => {
    setMediaError('');
    setLivekitStatus('connecting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: publishVideo,
        audio: true,
      });
      localStreamRef.current = stream;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }
      setCamOn(publishVideo);
      setMicOn(true);
    } catch {
      setMediaError('Camera or microphone permission was denied. Check browser permissions to stream audio/video.');
      setCamOn(false);
      setMicOn(false);
    }

    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        throw new Error('Authentication session expired. Please sign in again.');
      }

      const res = await fetch(apiUrl('/api/livekit/token'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          roomName: `lovelink-${roomDoc.id}`,
          participantDisplayName: currentUser.displayName,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.token || !data.wsUrl) {
        throw new Error(data.error || 'Could not obtain LiveKit room token.');
      }

      const lkRoom = new Room();
      roomClientRef.current = lkRoom;

      lkRoom.on(
        RoomEvent.TrackSubscribed,
        (track: RemoteTrack, _pub: RemoteTrackPublication, participant: RemoteParticipant) => {
          if (track.kind === Track.Kind.Video || track.kind === Track.Kind.Audio) {
            setRemoteTracks((prev) => {
              const existingStream = prev[participant.identity] || new MediaStream();
              existingStream.addTrack(track.mediaStreamTrack);
              return { ...prev, [participant.identity]: existingStream };
            });
          }
        }
      );

      lkRoom.on(
        RoomEvent.TrackUnsubscribed,
        (track: RemoteTrack, _pub: RemoteTrackPublication, participant: RemoteParticipant) => {
          setRemoteTracks((prev) => {
            const stream = prev[participant.identity];
            if (stream) {
              stream.removeTrack(track.mediaStreamTrack);
            }
            return { ...prev };
          });
        }
      );

      lkRoom.on(RoomEvent.ParticipantDisconnected, (participant: RemoteParticipant) => {
        setRemoteTracks((prev) => {
          const copy = { ...prev };
          delete copy[participant.identity];
          return copy;
        });
      });

      await lkRoom.connect(data.wsUrl, data.token);
      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getTracks()) {
          await lkRoom.localParticipant.publishTrack(track);
        }
      }
      setLivekitStatus('connected');
    } catch (err: any) {
      setLivekitStatus('unconfigured');
      setMediaError(err?.message || 'LiveKit Cloud connection could not be established.');
    }
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setMediaError('');
    const title = newTitle.trim();
    if (!title) return;

    if (currentUser.accountMode === 'youth') {
      const check = filterYouthContent(title);
      if (!check.safe) {
        setMediaError(check.reason || 'Room title blocked by Youth Mode safety filter.');
        return;
      }
    }

    if (isPrivate && newPasscode.trim().length < 3) {
      setMediaError('Private rooms require a passcode of at least 3 characters.');
      return;
    }

    setCreating(true);
    try {
      const nowIso = new Date().toISOString();
      const passcodeHash = isPrivate ? await sha256Hex(newPasscode.trim()) : undefined;
      const hostParticipant: LiveParticipant = {
        uid: currentUser.uid,
        name: currentUser.displayName,
        avatar: currentUser.avatar,
        isMuted: false,
        isCameraOn: true,
        isHost: true,
      };

      const newRoomPayload = {
        title: title.slice(0, 120),
        hostName: currentUser.displayName,
        hostUid: currentUser.uid,
        type: newType,
        audienceMode: currentUser.accountMode,
        isPrivate,
        ...(passcodeHash ? { passcodeHash } : {}),
        category: newCategory,
        avatar: currentUser.avatar,
        participants: [hostParticipant],
        recentComments: [],
        recentReactions: [],
        createdAt: nowIso,
      };

      const ref = await addDoc(collection(db, 'liveRooms'), newRoomPayload);
      const createdRoom: LiveRoomDoc = { ...newRoomPayload, id: ref.id };

      setCreateOpen(false);
      setNewTitle('');
      setNewPasscode('');
      setActiveRoomId(ref.id);
      await startRoomMedia(createdRoom, true);
    } catch (err: any) {
      setMediaError(err?.message || 'Failed to start Live Room.');
    } finally {
      setCreating(false);
    }
  };

  const handleJoinRoom = async (roomDoc: LiveRoomDoc, passcodeCheck?: string) => {
    setMediaError('');
    if (roomDoc.isPrivate && roomDoc.hostUid !== currentUser.uid && passcodeCheck === undefined) {
      setPasscodePromptRoom(roomDoc);
      setEnteredPasscode('');
      return;
    }

    if (roomDoc.isPrivate && roomDoc.hostUid !== currentUser.uid && passcodeCheck !== undefined) {
      const hashedInput = await sha256Hex(passcodeCheck.trim());
      const matches = roomDoc.passcodeHash
        ? hashedInput === roomDoc.passcodeHash
        : passcodeCheck === roomDoc.passcode;
      if (!matches) {
        setMediaError('Incorrect room passcode.');
        return;
      }
    }

    if (roomDoc.participants.length >= 10 && !roomDoc.participants.some((p) => p.uid === currentUser.uid)) {
      setMediaError('This Live Room has reached its maximum capacity of 10 participants.');
      return;
    }

    try {
      const canCamera = roomDoc.type === 'group' || roomDoc.hostUid === currentUser.uid;
      const existing = roomDoc.participants.some((p) => p.uid === currentUser.uid);
      if (!existing) {
        const updatedParticipants: LiveParticipant[] = [
          ...roomDoc.participants,
          {
            uid: currentUser.uid,
            name: currentUser.displayName,
            avatar: currentUser.avatar,
            isMuted: false,
            isCameraOn: canCamera,
            isHost: roomDoc.hostUid === currentUser.uid,
          },
        ];
        await updateDoc(doc(db, 'liveRooms', roomDoc.id), { participants: updatedParticipants });
      }
      setPasscodePromptRoom(null);
      setActiveRoomId(roomDoc.id);
      await startRoomMedia(roomDoc, canCamera);
    } catch (err: any) {
      setMediaError(err?.message || 'Could not join Live Room.');
    }
  };

  const handleLeaveRoom = async () => {
    if (!activeRoom) {
      stopMediaConnections();
      setActiveRoomId(null);
      return;
    }
    const isHost = activeRoom.hostUid === currentUser.uid;
    try {
      if (isHost) {
        await deleteDoc(doc(db, 'liveRooms', activeRoom.id));
      } else {
        const remaining = activeRoom.participants.filter((p) => p.uid !== currentUser.uid);
        await updateDoc(doc(db, 'liveRooms', activeRoom.id), { participants: remaining });
      }
    } catch {
      // Ignore cleanup errors
    } finally {
      stopMediaConnections();
      setActiveRoomId(null);
    }
  };

  const handleToggleMic = async () => {
    const next = !micOn;
    setMicOn(next);
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    roomClientRef.current?.localParticipant.setMicrophoneEnabled(next).catch(() => {});
    if (activeRoom) {
      const updated = activeRoom.participants.map((p) =>
        p.uid === currentUser.uid ? { ...p, isMuted: !next } : p
      );
      await updateDoc(doc(db, 'liveRooms', activeRoom.id), { participants: updated }).catch(() => {});
    }
  };

  const handleToggleCamera = async () => {
    if (activeRoom?.type === 'host' && activeRoom.hostUid !== currentUser.uid) {
      setMediaError('In Host Live mode, only the host broadcasts video.');
      return;
    }
    const next = !camOn;
    setCamOn(next);
    localStreamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
    roomClientRef.current?.localParticipant.setCameraEnabled(next).catch(() => {});
    if (activeRoom) {
      const updated = activeRoom.participants.map((p) =>
        p.uid === currentUser.uid ? { ...p, isCameraOn: next } : p
      );
      await updateDoc(doc(db, 'liveRooms', activeRoom.id), { participants: updated }).catch(() => {});
    }
  };

  const handleHostMuteParticipant = async (targetUid: string) => {
    if (!activeRoom || activeRoom.hostUid !== currentUser.uid) return;
    const updated = activeRoom.participants.map((p) =>
      p.uid === targetUid ? { ...p, isMuted: !p.isMuted } : p
    );
    await updateDoc(doc(db, 'liveRooms', activeRoom.id), { participants: updated });
  };

  const handleHostRemoveParticipant = async (targetUid: string) => {
    if (!activeRoom || activeRoom.hostUid !== currentUser.uid) return;
    const remaining = activeRoom.participants.filter((p) => p.uid !== targetUid);
    await updateDoc(doc(db, 'liveRooms', activeRoom.id), { participants: remaining });
  };

  const handleSendComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoom || !commentText.trim()) return;
    const text = commentText.trim().slice(0, 300);
    if (currentUser.accountMode === 'youth') {
      const check = filterYouthContent(text);
      if (!check.safe) {
        setMediaError(check.reason || 'Comment blocked by Youth safety filter.');
        return;
      }
    }
    const nextComments: LiveComment[] = [
      ...(activeRoom.recentComments || []).slice(-29),
      {
        id: `${Date.now()}`,
        senderUid: currentUser.uid,
        senderName: currentUser.displayName,
        text,
        createdAt: new Date().toISOString(),
      },
    ];
    setCommentText('');
    await updateDoc(doc(db, 'liveRooms', activeRoom.id), { recentComments: nextComments }).catch(() => {});
  };

  const handleSendReaction = async (emoji: string) => {
    if (!activeRoom) return;
    const nextReactions: LiveReaction[] = [
      ...(activeRoom.recentReactions || []).slice(-11),
      {
        id: `${Date.now()}-${Math.random()}`,
        emoji,
        senderName: currentUser.displayName,
        createdAt: new Date().toISOString(),
      },
    ];
    await updateDoc(doc(db, 'liveRooms', activeRoom.id), { recentReactions: nextReactions }).catch(() => {});
  };

  // ==================== ACTIVE ROOM STAGE ====================
  if (activeRoom) {
    const isHost = activeRoom.hostUid === currentUser.uid;

    return (
      <div className="space-y-4">
        <div className="bg-[#100c1c] border border-purple-500/25 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-purple-300">
              <Radio className="w-4 h-4 text-fuchsia-400" />
              <span className="font-semibold">
                {activeRoom.type === 'host' ? 'HOST LIVE' : 'GROUP LIVE'} · {activeRoom.category}
              </span>
              <span>·</span>
              <span>{activeRoom.participants.length}/10 Participants</span>
              <span>·</span>
              <span>
                {livekitStatus === 'connected'
                  ? 'LiveKit Cloud Connected'
                  : livekitStatus === 'connecting'
                    ? 'Connecting LiveKit...'
                    : 'Local Media Preview'}
              </span>
            </div>
            <h2 className="text-xl font-bold text-white">{activeRoom.title}</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleToggleMic}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold border flex items-center gap-1.5 ${
                micOn
                  ? 'bg-[#17122a] border-purple-500/35 text-white'
                  : 'bg-red-950/60 border-red-500/40 text-red-200'
              }`}
            >
              {micOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
              <span>{micOn ? 'Mute Mic' : 'Unmute'}</span>
            </button>

            <button
              type="button"
              onClick={handleToggleCamera}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold border flex items-center gap-1.5 ${
                camOn
                  ? 'bg-[#17122a] border-purple-500/35 text-white'
                  : 'bg-red-950/60 border-red-500/40 text-red-200'
              }`}
            >
              {camOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
              <span>{camOn ? 'Camera Off' : 'Camera On'}</span>
            </button>

            <button
              type="button"
              onClick={handleLeaveRoom}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-red-600 hover:bg-red-500 text-white flex items-center gap-1.5"
            >
              {isHost ? <Power className="w-4 h-4" /> : <LogOut className="w-4 h-4" />}
              <span>{isHost ? 'End Live' : 'Leave Live'}</span>
            </button>
          </div>
        </div>

        {mediaError && (
          <div className="p-3 rounded-xl bg-amber-950/60 border border-amber-500/40 text-xs text-amber-200 flex items-center justify-between">
            <span>{mediaError}</span>
            <button type="button" onClick={() => setMediaError('')}>
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Video Grid (10 Participants Max) */}
          <div className="lg:col-span-8 space-y-4">
            <div
              className={`grid gap-3 ${
                activeRoom.type === 'host'
                  ? 'grid-cols-1 sm:grid-cols-2'
                  : 'grid-cols-2 sm:grid-cols-3'
              }`}
            >
              {activeRoom.participants.map((p) => {
                const isSelf = p.uid === currentUser.uid;
                const remoteStream = remoteTracks[p.uid];
                const showVideoFeed = isSelf ? camOn : Boolean(remoteStream && p.isCameraOn);

                return (
                  <div
                    key={p.uid}
                    className={`relative rounded-2xl overflow-hidden bg-[#0b0814] border ${
                      p.isHost ? 'border-fuchsia-500/60' : 'border-purple-500/25'
                    } ${activeRoom.type === 'host' && p.isHost ? 'sm:col-span-2 aspect-video' : 'aspect-video'}`}
                  >
                    {isSelf ? (
                      <video
                        ref={localVideoRef}
                        autoPlay
                        muted
                        playsInline
                        className={`w-full h-full object-cover ${camOn ? 'block' : 'hidden'}`}
                      />
                    ) : remoteStream ? (
                      <video
                        autoPlay
                        playsInline
                        ref={(el) => {
                          if (el && el.srcObject !== remoteStream) {
                            el.srcObject = remoteStream;
                          }
                        }}
                        className="w-full h-full object-cover"
                      />
                    ) : null}

                    {!showVideoFeed && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#0b0814]">
                        <img
                          src={resolveAssetUrl(p.avatar)}
                          alt={p.name}
                          className="w-16 h-16 rounded-2xl object-cover border border-purple-500/40"
                          referrerPolicy="no-referrer"
                        />
                        <span className="text-xs text-slate-400">
                          {p.isCameraOn ? 'Waiting for stream...' : 'Camera off'}
                        </span>
                      </div>
                    )}

                    <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/85 to-transparent flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-white truncate">
                        <span>{p.name}</span>
                        {p.isHost && (
                          <span className="px-1.5 py-0.5 text-[10px] bg-fuchsia-600 rounded">HOST</span>
                        )}
                        {p.isMuted && <MicOff className="w-3.5 h-3.5 text-red-400" />}
                      </div>

                      {isHost && !isSelf && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleHostMuteParticipant(p.uid)}
                            title={p.isMuted ? 'Unmute participant' : 'Mute participant'}
                            className="p-1.5 rounded-lg bg-black/70 hover:bg-purple-900 text-slate-200"
                          >
                            <VolumeX className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleHostRemoveParticipant(p.uid)}
                            title="Remove participant"
                            className="p-1.5 rounded-lg bg-black/70 hover:bg-red-700 text-red-300"
                          >
                            <UserX className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="bg-[#100c1c] border border-purple-500/20 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {LIVE_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => handleSendReaction(emoji)}
                    className="px-3 py-1.5 bg-[#090710] hover:bg-purple-950/70 border border-purple-500/25 rounded-xl text-base transition-transform hover:scale-110"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2 overflow-hidden">
                {(activeRoom.recentReactions || []).slice(-5).map((r) => (
                  <span key={r.id} className="text-xs text-purple-200 bg-purple-950/60 px-2 py-1 rounded-lg">
                    {r.emoji} {r.senderName.split(' ')[0]}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Live Comments Column */}
          <div className="lg:col-span-4 bg-[#100c1c] border border-purple-500/20 rounded-2xl flex flex-col h-[500px]">
            <div className="px-4 py-3 border-b border-purple-500/20 flex items-center justify-between">
              <span className="text-xs font-semibold text-purple-200">Live Comments</span>
              <span className="text-[11px] text-slate-400">
                {activeRoom.audienceMode === 'youth' ? 'Youth Filtered' : '18+ Room'}
              </span>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {(activeRoom.recentComments || []).length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8">Say hello to everyone in the room.</p>
              ) : (
                (activeRoom.recentComments || []).map((c) => (
                  <div key={c.id} className="p-2.5 rounded-xl bg-[#090710] border border-purple-500/15 space-y-0.5">
                    <span className="text-[11px] font-semibold text-purple-300">{c.senderName}</span>
                    <p className="text-xs text-slate-200">{c.text}</p>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleSendComment} className="p-3 border-t border-purple-500/20 flex gap-2">
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Write a live comment..."
                className="flex-1 bg-[#090710] border border-purple-500/25 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-purple-400"
              />
              <button
                type="submit"
                className="px-3 py-2 bg-purple-600 hover:bg-purple-500 text-white rounded-xl text-xs font-semibold"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  // ==================== LIVE ROOMS DIRECTORY ====================
  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium text-purple-300">
            <ShieldCheck className="w-4 h-4 text-purple-400" />
            <span>
              {currentUser.accountMode === 'youth'
                ? 'Youth Live Spaces (Ages 10–17 · Adult Rooms Hidden)'
                : 'Adult Live Spaces (Ages 18+ · Youth Rooms Hidden)'}
            </span>
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-white">LOVE LINK LIVE</h1>
          <p className="text-sm text-slate-400">
            Real-time WebRTC & LiveKit group video rooms for up to 10 participants.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="px-5 py-2.5 bg-gradient-to-r from-purple-600 to-fuchsia-600 text-white text-xs font-semibold rounded-xl shadow-lg hover:opacity-95 flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Start Live Room</span>
        </button>
      </div>

      {mediaError && (
        <div className="p-3.5 rounded-xl bg-red-950/60 border border-red-500/40 text-xs text-red-200 flex items-center justify-between">
          <span>{mediaError}</span>
          <button type="button" onClick={() => setMediaError('')}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {loadingRooms ? (
        <div className="py-20 flex flex-col items-center justify-center gap-3 text-purple-300">
          <Loader2 className="w-8 h-8 animate-spin" />
          <span className="text-xs text-slate-400">Loading active Live Rooms...</span>
        </div>
      ) : rooms.length === 0 ? (
        <div className="py-16 text-center space-y-4 bg-[#100c1c] border border-purple-500/20 rounded-3xl px-6">
          <Radio className="w-12 h-12 text-purple-500/40 mx-auto" />
          <h3 className="text-lg font-bold text-white">No Live Rooms running right now</h3>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Start a Host Live broadcast or a 10-person Group Live video chat for your community.
          </p>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="px-5 py-2.5 bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold rounded-xl"
          >
            Go Live Now
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {rooms.map((room) => (
            <div
              key={room.id}
              className="rounded-2xl bg-[#100c1c] border border-purple-500/25 overflow-hidden flex flex-col hover:border-purple-400/50 transition-all"
            >
              <div className="relative h-44 bg-[#090710]">
                <img
                  src={ASSET_IMAGES.liveRoomBanner}
                  alt={room.title}
                  className="w-full h-full object-cover opacity-80"
                  referrerPolicy="no-referrer"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#100c1c] via-black/40 to-transparent" />
                <div className="absolute top-3 left-3 flex items-center gap-2">
                  <span className="px-2.5 py-1 rounded-lg bg-fuchsia-600 text-white text-[11px] font-bold">
                    {room.type === 'host' ? 'HOST LIVE' : 'GROUP LIVE'}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-[#06050a]/85 text-slate-200 text-[11px] border border-purple-500/30 flex items-center gap-1">
                    {room.isPrivate ? <Lock className="w-3 h-3" /> : <Globe className="w-3 h-3" />}
                    <span>{room.isPrivate ? 'Private' : 'Public'}</span>
                  </span>
                </div>
                <div className="absolute bottom-3 left-4 right-4 flex items-center justify-between text-xs text-white">
                  <span className="font-semibold truncate">{room.category}</span>
                  <span className="flex items-center gap-1 shrink-0">
                    <Users className="w-3.5 h-3.5 text-purple-300" />
                    {room.participants.length}/10
                  </span>
                </div>
              </div>

              <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-white truncate">{room.title}</h3>
                  <p className="text-xs text-slate-400">Hosted by {room.hostName}</p>
                </div>

                <button
                  type="button"
                  onClick={() => handleJoinRoom(room)}
                  className="w-full py-2.5 bg-gradient-to-r from-purple-600 to-fuchsia-600 text-white text-xs font-semibold rounded-xl hover:opacity-95"
                >
                  Join Live
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create Room Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateRoom}
            className="bg-[#100c1c] border border-purple-500/30 rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-white">Start LOVE LINK LIVE</h3>
              <button type="button" onClick={() => setCreateOpen(false)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-purple-200">Room Title</label>
              <input
                type="text"
                required
                maxLength={120}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Evening Chill & Connect"
                className="w-full bg-[#090710] border border-purple-500/25 rounded-xl px-3.5 py-2.5 text-sm text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setNewType('host')}
                className={`p-3 rounded-xl border text-left space-y-1 ${
                  newType === 'host'
                    ? 'bg-purple-950/70 border-purple-400 text-white'
                    : 'bg-[#090710] border-purple-500/20 text-slate-400'
                }`}
              >
                <p className="text-xs font-bold">HOST LIVE</p>
                <p className="text-[11px]">1 host video + up to 9 guests</p>
              </button>
              <button
                type="button"
                onClick={() => setNewType('group')}
                className={`p-3 rounded-xl border text-left space-y-1 ${
                  newType === 'group'
                    ? 'bg-purple-950/70 border-purple-400 text-white'
                    : 'bg-[#090710] border-purple-500/20 text-slate-400'
                }`}
              >
                <p className="text-xs font-bold">GROUP LIVE</p>
                <p className="text-[11px]">Up to 10 cameras grid</p>
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-purple-200">Category</label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                className="w-full bg-[#090710] border border-purple-500/25 rounded-xl px-3.5 py-2.5 text-sm text-white"
              >
                {categoryOptions.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={isPrivate}
                onChange={(e) => setIsPrivate(e.target.checked)}
                className="w-4 h-4 accent-purple-600 rounded"
              />
              <span>Private Room (Passcode required)</span>
            </label>

            {isPrivate && (
              <input
                type="password"
                required
                value={newPasscode}
                onChange={(e) => setNewPasscode(e.target.value)}
                placeholder="Enter room passcode"
                className="w-full bg-[#090710] border border-purple-500/25 rounded-xl px-3.5 py-2.5 text-sm text-white"
              />
            )}

            <button
              type="submit"
              disabled={creating}
              className="w-full py-3 bg-gradient-to-r from-purple-600 to-fuchsia-600 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-2"
            >
              {creating && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Start Live Broadcast</span>
            </button>
          </form>
        </div>
      )}

      {/* Passcode Prompt */}
      {passcodePromptRoom && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleJoinRoom(passcodePromptRoom, enteredPasscode);
            }}
            className="bg-[#100c1c] border border-purple-500/30 rounded-3xl max-w-sm w-full p-6 space-y-4"
          >
            <h3 className="text-lg font-bold text-white">Enter Private Room Passcode</h3>
            <p className="text-xs text-slate-400">Room: {passcodePromptRoom.title}</p>
            <input
              type="password"
              required
              value={enteredPasscode}
              onChange={(e) => setEnteredPasscode(e.target.value)}
              placeholder="Passcode"
              className="w-full bg-[#090710] border border-purple-500/25 rounded-xl px-3.5 py-2.5 text-sm text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPasscodePromptRoom(null)}
                className="px-4 py-2 text-xs text-slate-300 bg-[#161126] rounded-xl"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-purple-600 rounded-xl"
              >
                Join Room
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
