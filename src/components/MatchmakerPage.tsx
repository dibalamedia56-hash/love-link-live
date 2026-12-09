import React, { useState, useEffect } from 'react';
import { Sparkles, ShieldCheck, HeartHandshake, Loader2, ArrowRight, AlertCircle } from 'lucide-react';
import { auth, db, collection, query, where, limit, getDocs } from '../firebase';
import { UserProfile } from '../types';
import { apiUrl } from '../utils/assets';

interface MatchmakerPageProps {
  currentUser: UserProfile;
  onNavigateDiscover: () => void;
}

export const MatchmakerPage: React.FC<MatchmakerPageProps> = ({ currentUser, onNavigateDiscover }) => {
  const [candidates, setCandidates] = useState<UserProfile[]>([]);
  const [selectedTarget, setSelectedTarget] = useState<UserProfile | null>(null);
  const [matchResult, setMatchResult] = useState<{
    compatibilityScore: number;
    sharedInterests: string[];
    compatibilityHighlights: string;
    icebreakerSuggestion: string;
  } | null>(null);
  const [loadingMatch, setLoadingMatch] = useState(false);

  const [quizAnswer1, setQuizAnswer1] = useState('Deep late-night conversations & shared goals');
  const [quizAnswer2, setQuizAnswer2] = useState('Honesty, warmth, and humor');
  const [quizResult, setQuizResult] = useState<{
    personalityTitle: string;
    description: string;
    idealMatchQualities: string;
    datingAdvice: string;
  } | null>(null);
  const [loadingQuiz, setLoadingQuiz] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (currentUser.accountMode !== 'adult') return;
    getDocs(query(collection(db, 'users'), where('accountMode', '==', 'adult'), limit(20)))
      .then((snap) => {
        const list: UserProfile[] = [];
        snap.forEach((d) => {
          if (d.id !== currentUser.uid) {
            const u = d.data() as UserProfile;
            if (!u.isSuspended) list.push({ ...u, uid: u.uid || d.id, id: d.id });
          }
        });
        setCandidates(list);
        if (list.length > 0) setSelectedTarget(list[0]);
      })
      .catch(() => {});
  }, [currentUser.uid, currentUser.accountMode]);

  // Youth Mode Isolation Guard: Never expose adult dating AI matchmaker to ages 10-17
  if (currentUser.accountMode === 'youth') {
    return (
      <div className="max-w-3xl mx-auto bg-[#100c1c] border border-purple-500/25 rounded-3xl p-8 space-y-6">
        <div className="flex items-center gap-3 text-purple-300">
          <ShieldCheck className="w-6 h-6 text-purple-400" />
          <span className="text-xs font-semibold uppercase tracking-wider">Youth Mode Protection (Ages 10–17)</span>
        </div>
        <h2 className="text-2xl font-bold text-white">Safe Friendship & Hobby Discovery</h2>
        <p className="text-sm text-slate-300 leading-relaxed">
          Dating and adult matchmaking features are automatically disabled for Youth Mode accounts. You can safely connect with peers aged 10–17 who share creative hobbies like music, art, gaming, and study groups.
        </p>
        <button
          type="button"
          onClick={onNavigateDiscover}
          className="px-5 py-3 bg-gradient-to-r from-purple-600 to-fuchsia-600 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-2"
        >
          <span>Explore Youth Mode Peers</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    );
  }

  const getAuthHeaders = async () => {
    const token = await auth.currentUser?.getIdToken();
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  };

  const handleAnalyzeMatch = async () => {
    if (!selectedTarget) return;
    setLoadingMatch(true);
    setMatchResult(null);
    setErrorMsg('');
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(apiUrl('/api/gemini/matchmaker'), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          userProfile: {
            displayName: currentUser.displayName,
            age: currentUser.age,
            country: currentUser.country,
            interests: currentUser.interests,
            bio: currentUser.bio,
          },
          targetProfile: {
            displayName: selectedTarget.displayName,
            age: selectedTarget.age,
            country: selectedTarget.country,
            interests: selectedTarget.interests,
            bio: selectedTarget.bio,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not analyze compatibility right now.');
      }
      if (data.compatibilityScore !== undefined) {
        setMatchResult(data);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to run compatibility analysis.');
    } finally {
      setLoadingMatch(false);
    }
  };

  const handleRunQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoadingQuiz(true);
    setQuizResult(null);
    setErrorMsg('');
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(apiUrl('/api/gemini/quiz'), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          answers: {
            connectionStyle: quizAnswer1,
            topValues: quizAnswer2,
            interests: currentUser.interests,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not generate personality insight right now.');
      }
      if (data.personalityTitle) {
        setQuizResult(data);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to run personality quiz.');
    } finally {
      setLoadingQuiz(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-white">AI Matchmaker (18+ Adult Mode)</h1>
        <p className="text-sm text-slate-400">
          Analyze shared compatibility with verified Adult Mode profiles and discover your connection style.
        </p>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-red-950/60 border border-red-500/40 text-xs text-red-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Compatibility Analyzer */}
        <div className="bg-[#100c1c] border border-purple-500/25 rounded-3xl p-6 space-y-5">
          <div className="flex items-center gap-2 text-purple-300">
            <HeartHandshake className="w-5 h-5" />
            <h2 className="text-base font-bold text-white">Profile Compatibility Check</h2>
          </div>

          {candidates.length === 0 ? (
            <p className="text-xs text-slate-400">
              No other Adult Mode profiles available yet. Invite or discover members to run compatibility checks.
            </p>
          ) : (
            <>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-purple-200">Select Adult Member</label>
                <select
                  value={selectedTarget?.uid || ''}
                  onChange={(e) => {
                    const found = candidates.find((c) => c.uid === e.target.value) || null;
                    setSelectedTarget(found);
                  }}
                  className="w-full bg-[#090710] border border-purple-500/25 rounded-xl px-3.5 py-2.5 text-sm text-white"
                >
                  {candidates.map((c) => (
                    <option key={c.uid} value={c.uid}>
                      {c.displayName} (@{c.username}) · {c.country}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                disabled={loadingMatch || !selectedTarget}
                onClick={handleAnalyzeMatch}
                className="w-full py-3 bg-gradient-to-r from-purple-600 to-fuchsia-600 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-2"
              >
                {loadingMatch ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                <span>Analyze Compatibility</span>
              </button>

              {matchResult && (
                <div className="p-4 rounded-2xl bg-[#090710] border border-purple-500/30 space-y-2.5 text-xs">
                  <p className="text-lg font-bold text-fuchsia-300">
                    {matchResult.compatibilityScore}% Match Score
                  </p>
                  <p className="text-slate-200">{matchResult.compatibilityHighlights}</p>
                  <p className="text-purple-300">
                    <strong>Icebreaker:</strong> {matchResult.icebreakerSuggestion}
                  </p>
                </div>
              )}
            </>
          )}
        </div>

        {/* Personality Quiz */}
        <form
          onSubmit={handleRunQuiz}
          className="bg-[#100c1c] border border-purple-500/25 rounded-3xl p-6 space-y-4"
        >
          <h2 className="text-base font-bold text-white">Connection Style Quiz</h2>
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-purple-200">Ideal First Conversation</label>
            <input
              type="text"
              value={quizAnswer1}
              onChange={(e) => setQuizAnswer1(e.target.value)}
              className="w-full bg-[#090710] border border-purple-500/25 rounded-xl px-3.5 py-2.5 text-xs text-white"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-purple-200">Top Qualities You Value</label>
            <input
              type="text"
              value={quizAnswer2}
              onChange={(e) => setQuizAnswer2(e.target.value)}
              className="w-full bg-[#090710] border border-purple-500/25 rounded-xl px-3.5 py-2.5 text-xs text-white"
            />
          </div>
          <button
            type="submit"
            disabled={loadingQuiz}
            className="w-full py-3 bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-2"
          >
            {loadingQuiz && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>Generate Personality Insight</span>
          </button>

          {quizResult && (
            <div className="p-4 rounded-2xl bg-[#090710] border border-purple-500/30 space-y-2 text-xs">
              <p className="font-bold text-purple-300 text-sm">{quizResult.personalityTitle}</p>
              <p className="text-slate-200">{quizResult.description}</p>
              <p className="text-slate-400">{quizResult.datingAdvice}</p>
            </div>
          )}
        </form>
      </div>
    </div>
  );
};
