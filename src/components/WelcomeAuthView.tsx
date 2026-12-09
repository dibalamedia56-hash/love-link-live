import React, { useState, useRef, useEffect } from 'react';
import {
  ShieldCheck, Lock, Phone, ArrowRight, Eye, EyeOff, Loader2,
  CheckCircle2, AlertCircle, UserCheck, Radio, MessageCircle,
  KeyRound, ArrowLeft, Sparkles, Shield
} from 'lucide-react';
import { LoveLinkLogo } from './LoveLinkLogo';
import { CountrySelector } from './CountrySelector';
import { COUNTRIES } from '../data/countries';
import { CountryOption, UserProfile, UserSettingsData } from '../types';
import {
  auth, db, googleProvider,
  RecaptchaVerifier, EmailAuthProvider,
  signInWithPhoneNumber, signInWithEmailAndPassword, signInWithPopup,
  linkWithCredential, updatePassword, signOut,
  doc, getDoc, setDoc, updateDoc,
  mapFirebaseAuthError, ConfirmationResult
} from '../firebase';
import {
  calculateAge, getAccountModeForAge, hashPassword, verifyPassword,
  normalizePhoneE164, phoneToSyntheticEmail, sha256Hex
} from '../utils/crypto';

interface WelcomeAuthViewProps {
  onAuthComplete: (profile: UserProfile) => void;
}

type AuthScreen = 'welcome' | 'login' | 'signup' | 'forgot';

const DEFAULT_COUNTRY = COUNTRIES.find((c) => c.iso === 'US') || COUNTRIES[0];
const DEFAULT_AVATAR = '/src/assets/images/profile_avatar_1_1796823338867.jpg';

export const WelcomeAuthView: React.FC<WelcomeAuthViewProps> = ({ onAuthComplete }) => {
  const [screen, setScreen] = useState<AuthScreen>('welcome');

  // Shared Country / Phone State
  const [country, setCountry] = useState<CountryOption>(DEFAULT_COUNTRY);
  const [phoneInput, setPhoneInput] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Registration Fields
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [dob, setDob] = useState('');
  const [guardianContact, setGuardianContact] = useState('');
  const [agreedTerms, setAgreedTerms] = useState(false);

  // Login Options
  const [requireSmsOnLogin, setRequireSmsOnLogin] = useState(false);

  // OTP Verification Step State
  const [otpStep, setOtpStep] = useState<'form' | 'verify_otp' | 'reset_password'>('form');
  const [otpCode, setOtpCode] = useState('');
  const [confirmationResult, setConfirmationResult] = useState<ConfirmationResult | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [pendingAction, setPendingAction] = useState<'signup' | 'login_sms' | 'forgot' | null>(null);

  // Feedback & Legal Modals
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [legalModal, setLegalModal] = useState<'terms' | 'privacy' | null>(null);

  const recaptchaRef = useRef<RecaptchaVerifier | null>(null);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => setResendCooldown((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  const resetMessages = () => {
    setErrorMsg('');
    setInfoMsg('');
  };

  const switchScreen = (next: AuthScreen) => {
    resetMessages();
    setOtpStep('form');
    setOtpCode('');
    setConfirmationResult(null);
    setPendingAction(null);
    setScreen(next);
  };

  const getRecaptchaVerifier = (): RecaptchaVerifier => {
    if (recaptchaRef.current) {
      try {
        recaptchaRef.current.clear();
      } catch {
        // Ignore cleanup errors
      }
      recaptchaRef.current = null;
    }
    const container = document.getElementById('lovelink-recaptcha-container');
    if (container) {
      container.innerHTML = '';
    }
    const verifier = new RecaptchaVerifier(auth, 'lovelink-recaptcha-container', {
      size: 'invisible',
    });
    recaptchaRef.current = verifier;
    return verifier;
  };

  const computedAge = dob ? calculateAge(dob) : null;
  const isYouthAge = computedAge !== null && computedAge >= 10 && computedAge <= 17;

  // ==================== CREATE NEW ACCOUNT FLOW ====================
  const handleStartSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();

    const trimmedName = fullName.trim();
    const trimmedUsername = username.trim().replace(/^@/, '');
    const usernameLower = trimmedUsername.toLowerCase();

    if (trimmedName.length < 2) {
      setErrorMsg('Please enter your full name.');
      return;
    }
    if (!/^[a-zA-Z0-9_]{3,24}$/.test(trimmedUsername)) {
      setErrorMsg('Username must be 3–24 characters using only letters, numbers, and underscores.');
      return;
    }
    if (!dob) {
      setErrorMsg('Date of birth is required for age safety verification.');
      return;
    }
    const age = calculateAge(dob);
    if (age < 10) {
      setErrorMsg('Minimum registration age is 10 years old.');
      return;
    }
    if (age > 120) {
      setErrorMsg('Please enter a valid date of birth.');
      return;
    }
    if (age < 18 && !guardianContact.trim()) {
      setErrorMsg('Youth Mode (ages 10–17) requires a parent or guardian contact email/phone for safety controls.');
      return;
    }
    const localDigits = phoneInput.replace(/[^\d]/g, '');
    if (localDigits.length < 5) {
      setErrorMsg('Please enter a valid international phone number.');
      return;
    }
    if (password.length < 8) {
      setErrorMsg('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Password and Confirm Password do not match.');
      return;
    }
    if (!agreedTerms) {
      setErrorMsg('You must agree to the LOVE LINK Terms of Service and Privacy Policy.');
      return;
    }

    setLoading(true);
    try {
      // Check username uniqueness before sending SMS
      const unameSnap = await getDoc(doc(db, 'usernames', usernameLower));
      if (unameSnap.exists()) {
        setErrorMsg(`Username "@${trimmedUsername}" is already taken. Please choose another.`);
        setLoading(false);
        return;
      }

      const e164Phone = normalizePhoneE164(country.dialCode, phoneInput);
      const verifier = getRecaptchaVerifier();
      const result = await signInWithPhoneNumber(auth, e164Phone, verifier);

      setConfirmationResult(result);
      setPendingAction('signup');
      setOtpStep('verify_otp');
      setResendCooldown(60);
      setInfoMsg(`Verification code sent via SMS to ${e164Phone}.`);
    } catch (err: any) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  // ==================== CONFIRM OTP & COMPLETE SIGNUP ====================
  const handleVerifyOtpAndComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!confirmationResult) {
      setErrorMsg('Verification session expired. Please request a new SMS code.');
      return;
    }
    if (otpCode.trim().length < 6) {
      setErrorMsg('Please enter the complete 6-digit SMS verification code.');
      return;
    }

    setLoading(true);
    try {
      const credential = await confirmationResult.confirm(otpCode.trim());
      const user = credential.user;
      const e164Phone = user.phoneNumber || normalizePhoneE164(country.dialCode, phoneInput);
      const phoneHash = await sha256Hex(e164Phone);

      if (pendingAction === 'signup') {
        // Prevent duplicate accounts using the same verified phone number
        const [existingUserSnap, existingPhoneSnap] = await Promise.all([
          getDoc(doc(db, 'users', user.uid)),
          getDoc(doc(db, 'phoneRegistry', phoneHash)),
        ]);

        if (existingUserSnap.exists() || existingPhoneSnap.exists()) {
          await signOut(auth);
          setOtpStep('form');
          setOtpCode('');
          setScreen('login');
          setErrorMsg('An account already exists with this verified phone number. Please log in instead.');
          setLoading(false);
          return;
        }

        const age = calculateAge(dob);
        const accountMode = getAccountModeForAge(age);
        const trimmedUsername = username.trim().replace(/^@/, '');
        const usernameLower = trimmedUsername.toLowerCase();
        const nowIso = new Date().toISOString();

        // Hash password securely with PBKDF2
        const { hash, salt } = await hashPassword(password);

        // Link synthetic email+password credential when Email/Password provider is enabled
        try {
          const emailCred = EmailAuthProvider.credential(phoneToSyntheticEmail(e164Phone), password);
          await linkWithCredential(user, emailCred);
        } catch (linkErr: any) {
          // If Email/Password provider is disabled in Firebase Console, continue with Phone + PBKDF2 verification
          console.info('Optional email credential link skipped:', linkErr?.code || linkErr?.message);
        }

        const profile: UserProfile = {
          uid: user.uid,
          displayName: fullName.trim(),
          username: trimmedUsername,
          usernameLower,
          role: 'user',
          accountMode,
          age,
          country: country.name,
          countryCode: country.dialCode,
          phoneLast4: e164Phone.slice(-4),
          bio: accountMode === 'youth'
            ? 'Exploring safe friendships and creative interests on LOVE LINK Youth Mode.'
            : 'Ready to connect and build meaningful relationships on LOVE LINK.',
          interests: accountMode === 'youth' ? ['Music', 'Art', 'Gaming', 'Study'] : ['Travel', 'Music', 'Design'],
          avatar: DEFAULT_AVATAR,
          onlineStatus: true,
          isSuspended: false,
          phoneVerified: true,
          termsAcceptedAt: nowIso,
          ...(accountMode === 'youth' ? { guardianApprovalRequired: true, guardianContact: guardianContact.trim() } : {}),
          createdAt: nowIso,
        };

        const defaultSettings: UserSettingsData = {
          uid: user.uid,
          privacyProfileVisible: accountMode === 'adult',
          notifyConnectionReqs: true,
          notifyMessages: true,
          notifyLiveInvites: true,
          notifyRoomActivity: true,
          strictContentFilter: accountMode === 'youth',
          requireGuardianApproval: accountMode === 'youth',
        };

        await Promise.all([
          setDoc(doc(db, 'users', user.uid), profile),
          setDoc(doc(db, 'users', user.uid, 'private', 'credentials'), {
            uid: user.uid,
            phoneNumber: e164Phone,
            dob,
            passwordHash: hash,
            passwordSalt: salt,
            smsVerificationRequired: false,
            updatedAt: nowIso,
          }),
          setDoc(doc(db, 'phoneRegistry', phoneHash), { uid: user.uid, createdAt: nowIso }),
          setDoc(doc(db, 'usernames', usernameLower), { uid: user.uid, createdAt: nowIso }),
          setDoc(doc(db, 'userSettings', user.uid), defaultSettings),
        ]);

        onAuthComplete(profile);
      } else if (pendingAction === 'login_sms') {
        // Verify password against private credentials after real SMS confirmation
        const privSnap = await getDoc(doc(db, 'users', user.uid, 'private', 'credentials'));
        const userSnap = await getDoc(doc(db, 'users', user.uid));

        if (!userSnap.exists()) {
          await signOut(auth);
          setOtpStep('form');
          setErrorMsg('No LOVE LINK profile is registered for this phone number. Please create a new account.');
          setLoading(false);
          return;
        }

        const profileData = userSnap.data() as UserProfile;
        if (profileData.isSuspended) {
          await signOut(auth);
          setOtpStep('form');
          setErrorMsg('This account has been suspended due to community guideline violations.');
          setLoading(false);
          return;
        }

        if (privSnap.exists()) {
          const creds = privSnap.data();
          const valid = await verifyPassword(password, creds.passwordHash, creds.passwordSalt);
          if (!valid) {
            await signOut(auth);
            setOtpStep('form');
            setErrorMsg('Incorrect password for this phone number. Please try again or use Forgot Password.');
            setLoading(false);
            return;
          }
        }

        await updateDoc(doc(db, 'users', user.uid), { onlineStatus: true });
        onAuthComplete({ ...profileData, onlineStatus: true });
      } else if (pendingAction === 'forgot') {
        const userSnap = await getDoc(doc(db, 'users', user.uid));
        if (!userSnap.exists()) {
          await signOut(auth);
          setOtpStep('form');
          setErrorMsg('No registered account was found with this phone number.');
          setLoading(false);
          return;
        }
        setPassword('');
        setConfirmPassword('');
        setOtpStep('reset_password');
        setInfoMsg('Phone verified! Set your new password below.');
      }
    } catch (err: any) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  // ==================== LOGIN FLOW ====================
  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();

    const localDigits = phoneInput.replace(/[^\d]/g, '');
    if (localDigits.length < 5) {
      setErrorMsg('Please enter your registered phone number.');
      return;
    }
    if (!password) {
      setErrorMsg('Please enter your password.');
      return;
    }

    const e164Phone = normalizePhoneE164(country.dialCode, phoneInput);
    const syntheticEmail = phoneToSyntheticEmail(e164Phone);

    setLoading(true);
    try {
      if (!requireSmsOnLogin) {
        try {
          const cred = await signInWithEmailAndPassword(auth, syntheticEmail, password);
          const userSnap = await getDoc(doc(db, 'users', cred.user.uid));
          if (!userSnap.exists()) {
            await signOut(auth);
            setErrorMsg('Account profile not found. Please create a new account.');
            setLoading(false);
            return;
          }
          const profileData = userSnap.data() as UserProfile;
          if (profileData.isSuspended) {
            await signOut(auth);
            setErrorMsg('This account has been suspended. Contact support for assistance.');
            setLoading(false);
            return;
          }
          await updateDoc(doc(db, 'users', cred.user.uid), { onlineStatus: true });
          onAuthComplete({ ...profileData, onlineStatus: true });
          return;
        } catch (emailErr: any) {
          // If Email/Password provider isn't enabled or user is phone-only, escalate cleanly to SMS verification
          if (
            emailErr?.code !== 'auth/operation-not-allowed' &&
            emailErr?.code !== 'auth/user-not-found'
          ) {
            if (emailErr?.code === 'auth/invalid-credential') {
              setRequireSmsOnLogin(true);
              setErrorMsg(
                'Invalid phone/password or account requires SMS verification. "Verify login with SMS OTP code" is now enabled — verify your password and click Login to sign in via SMS.'
              );
              setLoading(false);
              return;
            }
            throw emailErr;
          }
        }
      }

      // Trigger real Firebase SMS verification (either requested by user or required by auth provider)
      const verifier = getRecaptchaVerifier();
      const result = await signInWithPhoneNumber(auth, e164Phone, verifier);
      setConfirmationResult(result);
      setPendingAction('login_sms');
      setOtpStep('verify_otp');
      setResendCooldown(60);
      setInfoMsg(`SMS security verification sent to ${e164Phone}.`);
    } catch (err: any) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  // ==================== FORGOT PASSWORD FLOW ====================
  const handleSendForgotOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();

    const localDigits = phoneInput.replace(/[^\d]/g, '');
    if (localDigits.length < 5) {
      setErrorMsg('Please enter the phone number linked to your account.');
      return;
    }

    const e164Phone = normalizePhoneE164(country.dialCode, phoneInput);
    setLoading(true);
    try {
      const verifier = getRecaptchaVerifier();
      const result = await signInWithPhoneNumber(auth, e164Phone, verifier);
      setConfirmationResult(result);
      setPendingAction('forgot');
      setOtpStep('verify_otp');
      setResendCooldown(60);
      setInfoMsg(`Password reset SMS code sent to ${e164Phone}.`);
    } catch (err: any) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleSaveNewPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();

    if (password.length < 8) {
      setErrorMsg('New password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }

    const user = auth.currentUser;
    if (!user) {
      setErrorMsg('Verification session expired. Please restart Forgot Password.');
      return;
    }

    setLoading(true);
    try {
      const { hash, salt } = await hashPassword(password);
      await updateDoc(doc(db, 'users', user.uid, 'private', 'credentials'), {
        passwordHash: hash,
        passwordSalt: salt,
        updatedAt: new Date().toISOString(),
      });

      try {
        await updatePassword(user, password);
      } catch {
        if (user.phoneNumber) {
          try {
            const emailCred = EmailAuthProvider.credential(phoneToSyntheticEmail(user.phoneNumber), password);
            await linkWithCredential(user, emailCred);
          } catch {
            // Optional if Email/Password provider is disabled
          }
        }
      }

      const userSnap = await getDoc(doc(db, 'users', user.uid));
      if (userSnap.exists()) {
        await updateDoc(doc(db, 'users', user.uid), { onlineStatus: true });
        onAuthComplete({ ...(userSnap.data() as UserProfile), onlineStatus: true });
      } else {
        switchScreen('login');
        setInfoMsg('Password reset complete. You can now log in.');
      }
    } catch (err: any) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0 || !pendingAction) return;
    resetMessages();
    setLoading(true);
    try {
      const e164Phone = normalizePhoneE164(country.dialCode, phoneInput);
      const verifier = getRecaptchaVerifier();
      const result = await signInWithPhoneNumber(auth, e164Phone, verifier);
      setConfirmationResult(result);
      setResendCooldown(60);
      setInfoMsg(`A new verification code was sent to ${e164Phone}.`);
    } catch (err: any) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  // ==================== ADMIN GOOGLE SIGN-IN (RESTRICTED) ====================
  const handleAdminGoogleLogin = async () => {
    resetMessages();
    setLoading(true);
    try {
      const res = await signInWithPopup(auth, googleProvider);
      const user = res.user;
      const snap = await getDoc(doc(db, 'users', user.uid));
      if (snap.exists()) {
        const profile = snap.data() as UserProfile;
        onAuthComplete(profile);
      } else if (user.email?.toLowerCase() === 'dibalamedia56@gmail.com' && user.emailVerified) {
        const nowIso = new Date().toISOString();
        const adminProfile: UserProfile = {
          uid: user.uid,
          email: user.email,
          displayName: user.displayName || 'LOVE LINK Admin',
          username: 'lovelink_admin',
          usernameLower: 'lovelink_admin',
          role: 'admin',
          accountMode: 'adult',
          age: 28,
          country: 'United States',
          countryCode: '+1',
          phoneLast4: '0000',
          bio: 'Platform Administrator',
          interests: ['Community', 'Safety'],
          avatar: user.photoURL || DEFAULT_AVATAR,
          onlineStatus: true,
          isSuspended: false,
          phoneVerified: true,
          termsAcceptedAt: nowIso,
          createdAt: nowIso,
        };
        await setDoc(doc(db, 'users', user.uid), adminProfile);
        onAuthComplete(adminProfile);
      } else {
        await signOut(auth);
        setErrorMsg('Please create an account using your phone number.');
      }
    } catch (err: any) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#06050a] text-slate-100 flex flex-col">
      {/* Persistent invisible reCAPTCHA container for Firebase Phone Auth */}
      <div id="lovelink-recaptcha-container" />

      {/* Top Navigation Bar (3-Zone Contract) */}
      <header className="sticky top-0 z-40 backdrop-blur-xl bg-[#06050a]/85 border-b border-purple-500/15 px-6 py-4">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => switchScreen('welcome')}
            className="text-left focus:outline-none whitespace-nowrap shrink-0"
          >
            <LoveLinkLogo size="sm" />
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-300">
            <button
              type="button"
              onClick={() => switchScreen('welcome')}
              className="hover:text-purple-300 transition-colors whitespace-nowrap shrink-0"
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => switchScreen('signup')}
              className="hover:text-purple-300 transition-colors whitespace-nowrap shrink-0"
            >
              Sign Up
            </button>
            <button
              type="button"
              onClick={() => switchScreen('login')}
              className="hover:text-purple-300 transition-colors whitespace-nowrap shrink-0"
            >
              Login
            </button>
            <button
              type="button"
              onClick={() => setLegalModal('privacy')}
              className="hover:text-purple-300 transition-colors whitespace-nowrap shrink-0"
            >
              Safety & Privacy
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => switchScreen('signup')}
              className="px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-purple-600 via-violet-600 to-fuchsia-600 rounded-xl hover:opacity-95 shadow-lg shadow-purple-900/40 transition-all whitespace-nowrap shrink-0"
            >
              Create New Account
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-10 md:py-16 flex flex-col justify-center">
        {screen === 'welcome' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            {/* Left Column: Hero Welcome & Primary Actions */}
            <div className="lg:col-span-7 flex flex-col justify-center space-y-8">
              <div className="space-y-5">
                <LoveLinkLogo size="lg" showTagline />

                <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-white leading-[1.08] max-w-2xl [text-wrap:balance]">
                  Connect People.{' '}
                  <span className="bg-gradient-to-r from-purple-400 via-violet-300 to-fuchsia-400 bg-clip-text text-transparent">
                    Build Connections.
                  </span>
                </h1>

                <p className="text-base sm:text-lg text-slate-300 max-w-xl leading-relaxed">
                  A global social community built around real phone verification, separate Youth Mode (ages 10–17) and Adult Mode (18+) spaces, private messaging, and live group rooms.
                </p>
              </div>

              {/* Welcome Primary Action Buttons */}
              <div className="flex flex-wrap items-center gap-3.5">
                <button
                  type="button"
                  onClick={() => switchScreen('signup')}
                  className="px-6 py-3.5 text-sm font-semibold text-white bg-gradient-to-r from-purple-600 via-violet-600 to-fuchsia-600 rounded-xl hover:opacity-95 shadow-xl shadow-purple-900/40 transition-all flex items-center gap-2 whitespace-nowrap shrink-0"
                >
                  <span>Create New Account</span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => switchScreen('login')}
                  className="px-6 py-3.5 text-sm font-semibold text-purple-100 bg-[#141024] border border-purple-500/35 hover:border-purple-400/70 hover:bg-[#1b1530] rounded-xl transition-all whitespace-nowrap shrink-0"
                >
                  Login
                </button>

                <button
                  type="button"
                  onClick={() => switchScreen('signup')}
                  className="px-4 py-3.5 text-sm font-medium text-purple-300 hover:text-white underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                >
                  Sign Up
                </button>
              </div>

              {/* Clean unboxed trust markers */}
              <div className="pt-6 border-t border-purple-500/15 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-400">
                <span className="flex items-center gap-1.5 text-purple-200">
                  <Phone className="w-3.5 h-3.5 text-purple-400" />
                  International SMS OTP Verified
                </span>
                <span aria-hidden="true">·</span>
                <span className="flex items-center gap-1.5 text-purple-200">
                  <ShieldCheck className="w-3.5 h-3.5 text-purple-400" />
                  Youth Mode (10–17) & Adult Mode (18+)
                </span>
                <span aria-hidden="true">·</span>
                <span className="flex items-center gap-1.5 text-purple-200">
                  <Radio className="w-3.5 h-3.5 text-purple-400" />
                  LiveKit Real-Time Rooms
                </span>
              </div>
            </div>

            {/* Right Column: Visual Feature Showcase */}
            <div className="lg:col-span-5 flex flex-col gap-5">
              <div className="relative rounded-3xl overflow-hidden border border-purple-500/25 bg-[#100c1c] flex-1 min-h-[340px]">
                <img
                  src="/src/assets/images/hero_romance_banner_1796823338718.jpg"
                  alt="LOVE LINK Connections"
                  className="w-full h-full object-cover min-h-[340px]"
                  referrerPolicy="no-referrer"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#06050a] via-[#06050a]/50 to-transparent flex flex-col justify-end p-6 space-y-3">
                  <p className="text-xs font-medium text-purple-300">
                    Verified Global Community · Safe Age Separation
                  </p>
                  <p className="text-base font-semibold text-white">
                    Youth accounts (10–17) stay strictly in moderated Youth Spaces, isolated from adult dating and adult Live Rooms.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="p-4 rounded-2xl bg-[#100c1c] border border-purple-500/20 space-y-1">
                  <UserCheck className="w-4 h-4 text-purple-400" />
                  <p className="text-xs font-semibold text-white">Phone Verified</p>
                  <p className="text-[11px] text-slate-400">1 account per phone</p>
                </div>
                <div className="p-4 rounded-2xl bg-[#100c1c] border border-purple-500/20 space-y-1">
                  <MessageCircle className="w-4 h-4 text-purple-400" />
                  <p className="text-xs font-semibold text-white">Private Chat</p>
                  <p className="text-[11px] text-slate-400">Connected only</p>
                </div>
                <div className="p-4 rounded-2xl bg-[#100c1c] border border-purple-500/20 space-y-1">
                  <Shield className="w-4 h-4 text-purple-400" />
                  <p className="text-xs font-semibold text-white">Age Safety</p>
                  <p className="text-[11px] text-slate-400">Min age 10+</p>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* ==================== AUTH CARD (LOGIN / CREATE ACCOUNT / FORGOT PASSWORD) ==================== */
          <div className="max-w-xl w-full mx-auto">
            <button
              type="button"
              onClick={() => switchScreen('welcome')}
              className="mb-5 inline-flex items-center gap-2 text-xs font-medium text-purple-300 hover:text-white transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Welcome</span>
            </button>

            <div className="rounded-3xl bg-[#100c1c] border border-purple-500/25 p-6 sm:p-8 shadow-2xl shadow-purple-950/30 space-y-6">
              <div className="flex items-center justify-between gap-4 border-b border-purple-500/15 pb-5">
                <div className="space-y-1">
                  <h2 className="text-2xl font-bold tracking-tight text-white">
                    {otpStep === 'verify_otp' && 'Verify Phone Number'}
                    {otpStep === 'reset_password' && 'Set New Password'}
                    {otpStep === 'form' && screen === 'signup' && 'Create New Account'}
                    {otpStep === 'form' && screen === 'login' && 'Login to LOVE LINK'}
                    {otpStep === 'form' && screen === 'forgot' && 'Reset Password'}
                  </h2>
                  <p className="text-xs text-slate-400">
                    {otpStep === 'verify_otp' && 'Enter the 6-digit SMS code sent by Firebase Phone Authentication.'}
                    {otpStep === 'reset_password' && 'Create a strong new password for your verified account.'}
                    {otpStep === 'form' && screen === 'signup' && 'Register worldwide with SMS phone verification.'}
                    {otpStep === 'form' && screen === 'login' && 'Sign in securely using your verified phone number and password.'}
                    {otpStep === 'form' && screen === 'forgot' && 'Verify your phone via SMS to reset your password.'}
                  </p>
                </div>
                <LoveLinkLogo size="sm" />
              </div>

              {errorMsg && (
                <div className="p-3.5 rounded-xl bg-red-950/60 border border-red-500/40 text-xs text-red-200 flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {infoMsg && (
                <div className="p-3.5 rounded-xl bg-purple-950/60 border border-purple-500/40 text-xs text-purple-200 flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-purple-400 shrink-0 mt-0.5" />
                  <span>{infoMsg}</span>
                </div>
              )}

              {/* STEP 2: REAL FIREBASE SMS OTP INPUT */}
              {otpStep === 'verify_otp' && (
                <form onSubmit={handleVerifyOtpAndComplete} className="space-y-5">
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-purple-200">
                      6-Digit SMS Verification Code
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/[^\d]/g, ''))}
                      placeholder="000000"
                      className="w-full bg-[#090710] border border-purple-500/35 focus:border-purple-400 focus:outline-none rounded-xl px-4 py-3.5 text-center text-xl font-mono tabular-nums tracking-[0.45em] text-white"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3.5 bg-gradient-to-r from-purple-600 via-violet-600 to-fuchsia-600 text-white text-sm font-semibold rounded-xl shadow-lg hover:opacity-95 disabled:opacity-60 flex items-center justify-center gap-2"
                  >
                    {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>Verify Code & Continue</span>
                  </button>

                  <div className="flex items-center justify-between text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setOtpStep('form');
                        setOtpCode('');
                        resetMessages();
                      }}
                      className="text-slate-400 hover:text-white"
                    >
                      Change phone number
                    </button>
                    <button
                      type="button"
                      disabled={resendCooldown > 0 || loading}
                      onClick={handleResendOtp}
                      className="text-purple-300 hover:text-purple-200 disabled:text-slate-500"
                    >
                      {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend SMS Code'}
                    </button>
                  </div>
                </form>
              )}

              {/* STEP 3: RESET PASSWORD AFTER SMS VERIFICATION */}
              {otpStep === 'reset_password' && (
                <form onSubmit={handleSaveNewPassword} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-purple-200">New Password</label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      className="w-full bg-[#090710] border border-purple-500/25 focus:border-purple-400 focus:outline-none rounded-xl px-4 py-2.5 text-sm text-white"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-purple-200">Confirm New Password</label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter new password"
                      className="w-full bg-[#090710] border border-purple-500/25 focus:border-purple-400 focus:outline-none rounded-xl px-4 py-2.5 text-sm text-white"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3.5 bg-gradient-to-r from-purple-600 via-violet-600 to-fuchsia-600 text-white text-sm font-semibold rounded-xl shadow-lg hover:opacity-95 disabled:opacity-60 flex items-center justify-center gap-2"
                  >
                    {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>Save New Password</span>
                  </button>
                </form>
              )}

              {/* STEP 1: CREATE NEW ACCOUNT FORM (8 FIELDS + SEARCHABLE COUNTRY + YOUTH/ADULT SAFETY) */}
              {otpStep === 'form' && screen === 'signup' && (
                <form onSubmit={handleStartSignup} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-purple-200">1. Full Name</label>
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Jane Doe"
                        className="w-full bg-[#090710] border border-purple-500/25 focus:border-purple-400 focus:outline-none rounded-xl px-3.5 py-2.5 text-sm text-white"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-purple-200">2. Username</label>
                      <input
                        type="text"
                        required
                        value={username}
                        onChange={(e) => setUsername(e.target.value.replace(/\s+/g, ''))}
                        placeholder="janedoe_99"
                        className="w-full bg-[#090710] border border-purple-500/25 focus:border-purple-400 focus:outline-none rounded-xl px-3.5 py-2.5 text-sm text-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-purple-200">3. Date of Birth</label>
                      <input
                        type="date"
                        required
                        value={dob}
                        onChange={(e) => setDob(e.target.value)}
                        max={new Date().toISOString().split('T')[0]}
                        className="w-full bg-[#090710] border border-purple-500/25 focus:border-purple-400 focus:outline-none rounded-xl px-3.5 py-2.5 text-sm text-white"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-purple-200">4. Country</label>
                      <CountrySelector value={country} onChange={setCountry} mode="country" />
                    </div>
                  </div>

                  {/* Age Safety Classification Banner */}
                  {computedAge !== null && computedAge >= 0 && (
                    <div className={`p-3 rounded-xl border text-xs flex items-start gap-2.5 ${
                      computedAge < 10
                        ? 'bg-red-950/60 border-red-500/40 text-red-200'
                        : isYouthAge
                          ? 'bg-violet-950/60 border-violet-400/40 text-violet-200'
                          : 'bg-purple-950/60 border-purple-500/40 text-purple-200'
                    }`}>
                      <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        {computedAge < 10 && (
                          <span>Minimum registration age is 10 years old.</span>
                        )}
                        {isYouthAge && (
                          <span>
                            <strong>Youth Mode (Age {computedAge}):</strong> Protected space for ages 10–17 with parental safety controls. Strictly separated from adult dating and adult Live Rooms.
                          </span>
                        )}
                        {computedAge >= 18 && (
                          <span>
                            <strong>Adult Mode (Age {computedAge}):</strong> Verified 18+ community access, isolated from Youth Mode accounts.
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {isYouthAge && (
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-purple-200">
                        Parent / Guardian Contact (Email or Phone for Youth Safety)
                      </label>
                      <input
                        type="text"
                        required
                        value={guardianContact}
                        onChange={(e) => setGuardianContact(e.target.value)}
                        placeholder="parent@example.com or +1..."
                        className="w-full bg-[#090710] border border-purple-500/25 focus:border-purple-400 focus:outline-none rounded-xl px-3.5 py-2.5 text-sm text-white"
                      />
                    </div>
                  )}

                  {/* 5. Phone Number with Automatic International Calling Code */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-purple-200">
                      5. Phone Number (International Calling Code Auto-Selected)
                    </label>
                    <div className="grid grid-cols-12 gap-2.5">
                      <div className="col-span-5 sm:col-span-4">
                        <CountrySelector value={country} onChange={setCountry} mode="dialCode" />
                      </div>
                      <div className="col-span-7 sm:col-span-8">
                        <input
                          type="tel"
                          required
                          value={phoneInput}
                          onChange={(e) => setPhoneInput(e.target.value)}
                          placeholder="Phone number without leading 0"
                          className="w-full bg-[#090710] border border-purple-500/25 focus:border-purple-400 focus:outline-none rounded-xl px-3.5 py-2.5 text-sm font-mono text-white"
                        />
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-400 font-mono">
                      SMS Verification Target: {country.dialCode} {phoneInput.replace(/[^\d]/g, '').replace(/^0+/, '') || '...'}
                    </p>
                  </div>

                  {/* 6. Password & 7. Confirm Password */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-purple-200">6. Password</label>
                      <div className="relative">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          minLength={8}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Min 8 characters"
                          className="w-full bg-[#090710] border border-purple-500/25 focus:border-purple-400 focus:outline-none rounded-xl pl-3.5 pr-9 py-2.5 text-sm text-white"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((s) => !s)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-purple-300"
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-purple-200">7. Confirm Password</label>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Confirm password"
                        className="w-full bg-[#090710] border border-purple-500/25 focus:border-purple-400 focus:outline-none rounded-xl px-3.5 py-2.5 text-sm text-white"
                      />
                    </div>
                  </div>

                  {/* 8. Agree to Terms and Privacy Policy */}
                  <label className="flex items-start gap-3 p-3 rounded-xl bg-[#090710] border border-purple-500/20 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={agreedTerms}
                      onChange={(e) => setAgreedTerms(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-purple-600 rounded"
                    />
                    <span className="text-xs text-slate-300 leading-relaxed">
                      8. I agree to the{' '}
                      <button type="button" onClick={() => setLegalModal('terms')} className="text-purple-300 underline hover:text-white">
                        Terms of Service
                      </button>{' '}
                      and{' '}
                      <button type="button" onClick={() => setLegalModal('privacy')} className="text-purple-300 underline hover:text-white">
                        Privacy Policy
                      </button>
                      .
                    </span>
                  </label>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3.5 bg-gradient-to-r from-purple-600 via-violet-600 to-fuchsia-600 text-white text-sm font-semibold rounded-xl shadow-lg hover:opacity-95 disabled:opacity-60 flex items-center justify-center gap-2"
                  >
                    {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>Send SMS Code & Verify Phone</span>
                  </button>

                  <div className="text-center pt-1">
                    <button
                      type="button"
                      onClick={() => switchScreen('login')}
                      className="text-xs text-purple-300 hover:text-white"
                    >
                      Already have a verified account? Login
                    </button>
                  </div>
                </form>
              )}

              {/* STEP 1: LOGIN FORM (PHONE + PASSWORD + FORGOT PASSWORD + SMS VERIFICATION OPTION) */}
              {otpStep === 'form' && screen === 'login' && (
                <form onSubmit={handleLoginSubmit} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-purple-200">Phone Number</label>
                    <div className="grid grid-cols-12 gap-2.5">
                      <div className="col-span-5 sm:col-span-4">
                        <CountrySelector value={country} onChange={setCountry} mode="dialCode" />
                      </div>
                      <div className="col-span-7 sm:col-span-8">
                        <input
                          type="tel"
                          required
                          value={phoneInput}
                          onChange={(e) => setPhoneInput(e.target.value)}
                          placeholder="Registered phone number"
                          className="w-full bg-[#090710] border border-purple-500/25 focus:border-purple-400 focus:outline-none rounded-xl px-3.5 py-2.5 text-sm font-mono text-white"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-purple-200">Password</label>
                      <button
                        type="button"
                        onClick={() => switchScreen('forgot')}
                        className="text-xs text-purple-300 hover:text-white"
                      >
                        Forgot Password?
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="w-full bg-[#090710] border border-purple-500/25 focus:border-purple-400 focus:outline-none rounded-xl pl-3.5 pr-9 py-2.5 text-sm text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-purple-300"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={requireSmsOnLogin}
                      onChange={(e) => setRequireSmsOnLogin(e.target.checked)}
                      className="w-4 h-4 accent-purple-600 rounded"
                    />
                    <span>Verify login with SMS OTP code</span>
                  </label>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3.5 bg-gradient-to-r from-purple-600 via-violet-600 to-fuchsia-600 text-white text-sm font-semibold rounded-xl shadow-lg hover:opacity-95 disabled:opacity-60 flex items-center justify-center gap-2"
                  >
                    {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>Login</span>
                  </button>

                  <div className="pt-3 border-t border-purple-500/15 flex flex-col gap-3 text-center">
                    <button
                      type="button"
                      onClick={() => switchScreen('signup')}
                      className="text-xs text-purple-300 hover:text-white"
                    >
                      New to LOVE LINK? Create New Account
                    </button>

                    <button
                      type="button"
                      onClick={handleAdminGoogleLogin}
                      className="text-[11px] text-slate-500 hover:text-purple-300 transition-colors"
                    >
                      Administrator Google Sign-In
                    </button>
                  </div>
                </form>
              )}

              {/* STEP 1: FORGOT PASSWORD FORM */}
              {otpStep === 'form' && screen === 'forgot' && (
                <form onSubmit={handleSendForgotOtp} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-purple-200">Registered Phone Number</label>
                    <div className="grid grid-cols-12 gap-2.5">
                      <div className="col-span-5 sm:col-span-4">
                        <CountrySelector value={country} onChange={setCountry} mode="dialCode" />
                      </div>
                      <div className="col-span-7 sm:col-span-8">
                        <input
                          type="tel"
                          required
                          value={phoneInput}
                          onChange={(e) => setPhoneInput(e.target.value)}
                          placeholder="Phone number"
                          className="w-full bg-[#090710] border border-purple-500/25 focus:border-purple-400 focus:outline-none rounded-xl px-3.5 py-2.5 text-sm font-mono text-white"
                        />
                      </div>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3.5 bg-gradient-to-r from-purple-600 via-violet-600 to-fuchsia-600 text-white text-sm font-semibold rounded-xl shadow-lg hover:opacity-95 disabled:opacity-60 flex items-center justify-center gap-2"
                  >
                    {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>Send SMS Verification Code</span>
                  </button>

                  <div className="text-center">
                    <button
                      type="button"
                      onClick={() => switchScreen('login')}
                      className="text-xs text-purple-300 hover:text-white"
                    >
                      Back to Login
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-purple-500/15 py-6 px-6 text-xs text-slate-500">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <span>LOVE LINK · Connect People. Build Connections.</span>
          <div className="flex items-center gap-6">
            <button type="button" onClick={() => setLegalModal('terms')} className="hover:text-purple-300">
              Terms of Service
            </button>
            <button type="button" onClick={() => setLegalModal('privacy')} className="hover:text-purple-300">
              Privacy Policy
            </button>
            <span>© 2026 LOVE LINK</span>
          </div>
        </div>
      </footer>

      {/* Terms & Privacy Policy Modal */}
      {legalModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#100c1c] border border-purple-500/30 rounded-3xl max-w-lg w-full p-6 sm:p-8 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-purple-500/20 pb-4">
              <h3 className="text-lg font-bold text-white">
                {legalModal === 'terms' ? 'LOVE LINK Terms of Service' : 'LOVE LINK Privacy & Age Safety Policy'}
              </h3>
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                className="text-slate-400 hover:text-white text-sm font-bold px-2 py-1"
              >
                ✕
              </button>
            </div>
            <div className="space-y-3 text-xs text-slate-300 leading-relaxed max-h-80 overflow-y-auto pr-1">
              <p>
                <strong>1. Age Eligibility & Youth Safety:</strong> Minimum registration age on LOVE LINK is 10 years old. Members aged 10–17 are automatically placed in <strong>Youth Mode</strong> with parental safety controls and are strictly isolated from adult dating profiles and adult Live Rooms. Members aged 18+ use <strong>Adult Mode</strong>.
              </p>
              <p>
                <strong>2. Phone Verification & Anti-Duplicate Policy:</strong> Every new account requires real SMS verification via Firebase Phone Authentication. Each verified phone number is bound to a single account to protect community trust.
              </p>
              <p>
                <strong>3. Community Conduct & Moderation:</strong> Harassment, impersonation, inappropriate content, or attempts to bypass age safety boundaries result in immediate account suspension. Users can block and report accounts at any time.
              </p>
              <p>
                <strong>4. Data & Credential Security:</strong> Phone numbers and password hashes are stored in owner-isolated Firebase Firestore private subcollections. LiveKit tokens are generated exclusively server-side.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setLegalModal(null)}
              className="w-full py-2.5 bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold rounded-xl"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
