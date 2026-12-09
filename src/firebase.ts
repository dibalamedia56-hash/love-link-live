import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  EmailAuthProvider,
  RecaptchaVerifier,
  signInWithPopup,
  signInWithPhoneNumber,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  linkWithCredential,
  updatePassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  signOut,
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence,
  deleteUser,
  ConfirmationResult,
  User as FirebaseUser
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  getDocs,
  addDoc,
  query,
  where,
  limit,
  onSnapshot
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const googleProvider = new GoogleAuthProvider();

// Ensure login sessions persist securely across browser restarts
setPersistence(auth, browserLocalPersistence).catch((err) => {
  console.warn('Could not enforce browserLocalPersistence:', err);
});

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    phoneNumber?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      phoneNumber: auth.currentUser?.phoneNumber,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map((provider) => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration: client is offline.');
    }
  }
}

testConnection();

export function mapFirebaseAuthError(error: any): string {
  const code = error?.code || '';
  switch (code) {
    case 'auth/invalid-phone-number':
      return 'The phone number format is invalid. Please include your country calling code and a valid number.';
    case 'auth/too-many-requests':
      return 'Too many verification attempts. Please wait a few minutes before trying again.';
    case 'auth/invalid-verification-code':
      return 'The 6-digit SMS verification code is incorrect. Please check your messages and try again.';
    case 'auth/code-expired':
      return 'The SMS verification code has expired. Please request a new code.';
    case 'auth/operation-not-allowed':
      return 'Phone Authentication is not enabled yet in your Firebase project. Please enable Phone sign-in in Firebase Console > Authentication > Sign-in method.';
    case 'auth/captcha-check-failed':
      return 'reCAPTCHA verification failed. Please ensure this app domain is listed under Authorized Domains in Firebase Console > Authentication > Settings.';
    case 'auth/invalid-app-credential':
      return 'Firebase app credential or reCAPTCHA verification could not be validated on this domain. Please verify Authorized Domains in Firebase Console.';
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Invalid phone number or password. Please verify your credentials or use Forgot Password.';
    case 'auth/user-not-found':
      return 'No account found with this phone number. Please create a new account first.';
    case 'auth/requires-recent-login':
      return 'For your security, please re-verify via SMS before updating sensitive credentials or deleting your account.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in popup was closed before completing.';
    default:
      return error?.message || 'Authentication failed. Please try again.';
  }
}

export {
  RecaptchaVerifier,
  EmailAuthProvider,
  signInWithPopup,
  signInWithPhoneNumber,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  linkWithCredential,
  updatePassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  signOut,
  onAuthStateChanged,
  deleteUser,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  getDocs,
  addDoc,
  query,
  where,
  limit,
  onSnapshot
};
export type { FirebaseUser, ConfirmationResult };
