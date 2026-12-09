export type AccountMode = 'youth' | 'adult';

export interface CountryOption {
  name: string;
  iso: string;
  dialCode: string;
}

export interface UserProfile {
  id?: string;
  uid: string;
  email?: string;
  displayName: string;
  username: string;
  usernameLower?: string;
  role: 'user' | 'admin';
  accountMode: AccountMode;
  age: number;
  country: string;
  countryCode: string;
  phoneLast4: string;
  bio: string;
  interests: string[];
  avatar: string;
  onlineStatus: boolean;
  isSuspended: boolean;
  phoneVerified: boolean;
  termsAcceptedAt: string;
  guardianApprovalRequired?: boolean;
  guardianContact?: string;
  createdAt: string;
}

export interface ConnectionRequest {
  id: string;
  senderUid: string;
  receiverUid: string;
  accountMode: AccountMode;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: string;
}

export interface MessageItem {
  id?: string;
  conversationId: string;
  senderUid: string;
  receiverUid: string;
  text: string;
  reactions: string[];
  read: boolean;
  createdAt: string;
}

export interface LikeItem {
  id: string;
  likerUid: string;
  likedUid: string;
  createdAt: string;
}

export interface LiveParticipant {
  uid: string;
  name: string;
  avatar: string;
  isMuted: boolean;
  isCameraOn: boolean;
  isHost: boolean;
}

export interface LiveRoomSession {
  id: string;
  title: string;
  hostName: string;
  hostUid: string;
  type: 'host' | 'group';
  audienceMode: AccountMode;
  isPrivate: boolean;
  passcode?: string;
  passcodeHash?: string;
  category: string;
  avatar: string;
  participants: LiveParticipant[];
  createdAt: string;
}

export interface AppNotification {
  id: string;
  recipientUid: string;
  senderUid: string;
  type: 'connection_request' | 'connection_accepted' | 'new_message' | 'live_invite' | 'live_activity';
  message: string;
  read: boolean;
  createdAt: string;
}

export interface UserSettingsData {
  uid: string;
  privacyProfileVisible: boolean;
  notifyConnectionReqs: boolean;
  notifyMessages: boolean;
  notifyLiveInvites: boolean;
  notifyRoomActivity: boolean;
  strictContentFilter: boolean;
  requireGuardianApproval: boolean;
  parentalPinHash?: string;
}

export interface ReportItem {
  id: string;
  reporterUid: string;
  reportedUid: string;
  reason: string;
  status: 'pending' | 'resolved';
  createdAt: string;
}
