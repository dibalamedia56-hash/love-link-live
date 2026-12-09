import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, Type } from '@google/genai';
import { AccessToken } from 'livekit-server-sdk';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

interface FirebaseAppletConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId?: string;
}

const firebaseConfig: FirebaseAppletConfig = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf-8')
);

interface AuthenticatedRequest extends Request {
  firebaseUid?: string;
  firebaseEmail?: string;
  firebasePhone?: string;
}

const PLACEHOLDER_VALUES = new Set([
  '',
  'MY_GEMINI_API_KEY',
  'MY_LIVEKIT_API_KEY',
  'MY_LIVEKIT_API_SECRET',
  'wss://your-livekit-server.livekit.cloud',
  'wss://lovelink-demo.livekit.cloud',
  'devkey',
  'secret',
]);

function isConfiguredEnv(val: string | undefined): val is string {
  return Boolean(val && !PLACEHOLDER_VALUES.has(val.trim()));
}

// Verify Firebase ID Token via Identity Toolkit accounts:lookup (requires no IAM role)
async function requireFirebaseAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required. Missing Bearer token.' });
      return;
    }

    const idToken = authHeader.slice('Bearer '.length).trim();
    if (!idToken || idToken.length > 4096) {
      res.status(401).json({ error: 'Invalid authentication token.' });
      return;
    }

    const verifyRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );

    if (!verifyRes.ok) {
      res.status(401).json({ error: 'Firebase session verification failed or expired.' });
      return;
    }

    const data = (await verifyRes.json()) as {
      users?: Array<{
        localId: string;
        email?: string;
        phoneNumber?: string;
        disabled?: boolean;
      }>;
    };

    const user = data.users?.[0];
    if (!user || !user.localId || user.disabled) {
      res.status(401).json({ error: 'User account is disabled or invalid.' });
      return;
    }

    req.firebaseUid = user.localId;
    req.firebaseEmail = user.email;
    req.firebasePhone = user.phoneNumber;
    next();
  } catch (err) {
    console.error('Auth verification error:', err);
    res.status(500).json({ error: 'Unable to verify authentication session.' });
  }
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!isConfiguredEnv(apiKey)) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sanitizeString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  const allowedOrigins = new Set<string>([
    'https://dibalamedia56-hash.github.io',
    ...(process.env.APP_URL ? [process.env.APP_URL.replace(/\/+$/, '')] : []),
  ]);

  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && allowedOrigins.has(origin.replace(/\/+$/, ''))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Health Check
  app.get('/api/health', (_req, res) => {
    const livekitReady =
      isConfiguredEnv(process.env.LIVEKIT_API_KEY) &&
      isConfiguredEnv(process.env.LIVEKIT_API_SECRET) &&
      isConfiguredEnv(process.env.LIVEKIT_URL);
    const geminiReady = isConfiguredEnv(process.env.GEMINI_API_KEY);
    res.json({ ok: true, livekitReady, geminiReady });
  });

  // LiveKit Token Generation Endpoint (Authenticated & Server-Secret Backed)
  app.post('/api/livekit/token', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const apiKey = process.env.LIVEKIT_API_KEY;
      const apiSecret = process.env.LIVEKIT_API_SECRET;
      const wsUrl = process.env.LIVEKIT_URL;

      if (!isConfiguredEnv(apiKey) || !isConfiguredEnv(apiSecret) || !isConfiguredEnv(wsUrl)) {
        res.status(503).json({
          error: 'LiveKit Cloud credentials (LIVEKIT_API_KEY, LIVEKIT_API_SECRET, LIVEKIT_URL) are not configured on the server.',
        });
        return;
      }

      const rawRoomName = sanitizeString(req.body?.roomName, 140);
      if (!/^lovelink-[a-zA-Z0-9_-]{1,128}$/.test(rawRoomName)) {
        res.status(400).json({ error: 'Invalid LiveKit room name.' });
        return;
      }

      const displayName = sanitizeString(req.body?.participantDisplayName, 64) || 'Member';
      // Always bind JWT identity to the server-verified Firebase UID
      const verifiedIdentity = req.firebaseUid!;

      const at = new AccessToken(apiKey, apiSecret, {
        identity: verifiedIdentity,
        name: displayName,
        ttl: '2h',
      });

      at.addGrant({
        roomJoin: true,
        room: rawRoomName,
        canPublish: true,
        canSubscribe: true,
        canPublishData: true,
        roomAdmin: false,
      });

      const token = await at.toJwt();
      res.json({ token, wsUrl });
    } catch (err: any) {
      console.error('Error generating LiveKit token:', err);
      res.status(500).json({ error: err?.message || 'Failed to generate LiveKit token' });
    }
  });

  // Gemini Matchmaker Route (Authenticated)
  app.post('/api/gemini/matchmaker', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({ error: 'GEMINI_API_KEY is not configured in server secrets.' });
        return;
      }

      const userProfile = req.body?.userProfile;
      const targetProfile = req.body?.targetProfile;
      if (!userProfile || typeof userProfile !== 'object' || !targetProfile || typeof targetProfile !== 'object') {
        res.status(400).json({ error: 'Invalid profile payloads.' });
        return;
      }

      const safeSummary = (p: any) => ({
        displayName: sanitizeString(p.displayName, 80),
        age: typeof p.age === 'number' ? p.age : 18,
        country: sanitizeString(p.country, 80),
        interests: Array.isArray(p.interests) ? p.interests.slice(0, 10).map((i: unknown) => sanitizeString(i, 40)) : [],
        bio: sanitizeString(p.bio, 300),
      });

      const prompt = `Analyze adult social compatibility between Member A and Member B based on their shared interests, bio, and background.\nMember A: ${JSON.stringify(safeSummary(userProfile))}\nMember B: ${JSON.stringify(safeSummary(targetProfile))}`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              compatibilityScore: { type: Type.INTEGER },
              sharedInterests: { type: Type.ARRAY, items: { type: Type.STRING } },
              compatibilityHighlights: { type: Type.STRING },
              icebreakerSuggestion: { type: Type.STRING },
            },
          },
        },
      });

      const rawText = (response.text || '{}').trim();
      const parsed = JSON.parse(rawText);
      res.json(parsed);
    } catch (err: any) {
      console.error('Matchmaker route error:', err);
      res.status(502).json({ error: err?.message || 'Failed to analyze compatibility.' });
    }
  });

  // Gemini Compatibility Quiz Route (Authenticated)
  app.post('/api/gemini/quiz', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({ error: 'GEMINI_API_KEY is not configured in server secrets.' });
        return;
      }

      const answers = req.body?.answers;
      if (!answers || typeof answers !== 'object') {
        res.status(400).json({ error: 'Invalid quiz answers payload.' });
        return;
      }

      const safeAnswers = {
        connectionStyle: sanitizeString(answers.connectionStyle, 200),
        topValues: sanitizeString(answers.topValues, 200),
        interests: Array.isArray(answers.interests)
          ? answers.interests.slice(0, 10).map((i: unknown) => sanitizeString(i, 40))
          : [],
      };

      const prompt = `Analyze the user's relationship and connection style responses: ${JSON.stringify(safeAnswers)}. Provide constructive personality insights.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              personalityTitle: { type: Type.STRING },
              description: { type: Type.STRING },
              idealMatchQualities: { type: Type.STRING },
              datingAdvice: { type: Type.STRING },
            },
          },
        },
      });

      const rawText = (response.text || '{}').trim();
      const parsed = JSON.parse(rawText);
      res.json(parsed);
    } catch (err: any) {
      console.error('Quiz route error:', err);
      res.status(502).json({ error: err?.message || 'Failed to generate personality insight.' });
    }
  });

  // Reject unknown API routes cleanly as JSON
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LOVE LINK server running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
