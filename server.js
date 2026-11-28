import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const BACKUP_FILE = path.join(DATA_DIR, 'rooms.json');
const ROOM_CODE_REGEX = /^[A-Z0-9]{6}$/;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const app = express();
app.use(express.json({ limit: '256kb' }));

// In-memory Map backed by local JSON file
const rooms = new Map();

function loadBackup() {
  try {
    if (!fs.existsSync(BACKUP_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(BACKUP_FILE, 'utf8'));
    for (const [code, room] of Object.entries(raw)) {
      if (ROOM_CODE_REGEX.test(code) && room && Array.isArray(room.members)) {
        rooms.set(code, room);
      }
    }
  } catch (err) {
    console.error('Failed to load rooms backup:', err.message);
  }
}

let writeChain = Promise.resolve();
function saveBackup() {
  const snapshot = JSON.stringify(Object.fromEntries(rooms), null, 2);
  writeChain = writeChain
    .then(async () => {
      await fs.promises.mkdir(DATA_DIR, { recursive: true });
      const tmp = `${BACKUP_FILE}.tmp`;
      await fs.promises.writeFile(tmp, snapshot, 'utf8');
      try {
        await fs.promises.rename(tmp, BACKUP_FILE);
      } catch {
        await fs.promises.writeFile(BACKUP_FILE, snapshot, 'utf8');
      }
    })
    .catch((err) => console.error('Failed to save rooms backup:', err.message));
  return writeChain;
}

function generateRoomCode() {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    const bytes = crypto.randomBytes(6);
    for (let i = 0; i < 6; i++) {
      code += CODE_CHARS[bytes[i] % CODE_CHARS.length];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function getOrCreateRoom(code) {
  let room = rooms.get(code);
  if (!room) {
    room = { code, createdAt: new Date().toISOString(), members: [] };
    rooms.set(code, room);
    saveBackup();
  }
  return room;
}

const cleanStr = (val, max = 300) => String(val ?? '').trim().slice(0, max);

loadBackup();

// Create a new 6-char room
app.post('/api/rooms', async (_req, res) => {
  const code = generateRoomCode();
  const room = { code, createdAt: new Date().toISOString(), members: [] };
  rooms.set(code, room);
  await saveBackup();
  res.status(201).json({ roomCode: code, room });
});

// Get room details & live member list (initializes valid 6-char room if visited via link/code)
app.get('/api/rooms/:code', (req, res) => {
  const code = cleanStr(req.params.code, 10).toUpperCase();
  if (!ROOM_CODE_REGEX.test(code)) {
    return res.status(400).json({ error: 'Room code must be 6 alphanumeric characters.' });
  }
  const room = getOrCreateRoom(code);
  res.json(room);
});

// Join room or update existing member profile
app.post('/api/rooms/:code/join', async (req, res) => {
  const code = cleanStr(req.params.code, 10).toUpperCase();
  if (!ROOM_CODE_REGEX.test(code)) {
    return res.status(400).json({ error: 'Room code must be 6 alphanumeric characters.' });
  }

  const name = cleanStr(req.body?.name, 80);
  const bio = cleanStr(req.body?.bio ?? req.body?.skills, 500);
  const looking_for = cleanStr(req.body?.looking_for, 500);
  const socialsInput = req.body?.socials || {};

  if (!name || !bio || !looking_for) {
    return res.status(400).json({ error: 'Name, skills/bio, and looking_for are required.' });
  }

  const socials = {
    linkedin: cleanStr(socialsInput.linkedin, 200),
    youtube: cleanStr(socialsInput.youtube, 200),
    instagram: cleanStr(socialsInput.instagram, 200),
    github: cleanStr(socialsInput.github, 200),
  };

  const room = getOrCreateRoom(code);
  const existingId = cleanStr(req.body?.memberId, 64);
  const existingIdx = existingId ? room.members.findIndex((m) => m.id === existingId) : -1;

  let member;
  if (existingIdx >= 0) {
    member = {
      ...room.members[existingIdx],
      name,
      bio,
      looking_for,
      socials,
      updatedAt: new Date().toISOString(),
    };
    room.members[existingIdx] = member;
  } else {
    member = {
      id: crypto.randomUUID(),
      name,
      bio,
      looking_for,
      socials,
      joinedAt: new Date().toISOString(),
    };
    room.members.unshift(member);
  }

  await saveBackup();
  res.json({ member, room });
});

function trimWords(text, maxWords) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  return words.length <= maxWords ? words.join(' ') : words.slice(0, maxWords).join(' ');
}

// AI Matchmaking endpoint using @google/genai + gemini-2.5-flash
app.post('/api/match', async (req, res) => {
  try {
    const code = cleanStr(req.body?.roomCode ?? req.body?.room_code, 10).toUpperCase();
    const seekerId = cleanStr(req.body?.userId ?? req.body?.user_id, 64);

    if (!ROOM_CODE_REGEX.test(code) || !seekerId) {
      return res.status(400).json({ error: 'Valid roomCode and userId are required.' });
    }

    const room = rooms.get(code);
    if (!room) {
      return res.status(404).json({ error: 'Room not found.' });
    }

    const seeker = room.members.find((m) => m.id === seekerId);
    if (!seeker) {
      return res.status(404).json({ error: 'Member profile not found in this room. Please join first.' });
    }

    const candidates = room.members.filter((m) => m.id !== seeker.id);
    if (candidates.length === 0) {
      return res.json({ matches: [] });
    }

    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({ error: 'GEMINI_API_KEY is missing in server environment.' });
    }

    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

    const prompt = [
      'You are an expert AI networking matchmaker at a live hackathon/meetup.',
      'Evaluate how well each candidate satisfies what the seeker is looking_for (and complementary mutual fit).',
      'Return matches ordered from highest compatibility to lowest.',
      'Constraints:',
      '- Only use exact candidate user_id values provided.',
      '- match_score: integer from 0 to 100.',
      '- matched_tags: 2 to 4 short relevant skill/interest tags.',
      '- match_reason: strictly maximum 12 words, punchy and specific.',
      '- icebreaker: strictly maximum 15 words, natural opener the seeker can say right now.',
      '',
      `SEEKER: ${JSON.stringify({
        name: seeker.name,
        skills_bio: seeker.bio,
        looking_for: seeker.looking_for,
      })}`,
      '',
      `CANDIDATES: ${JSON.stringify(
        candidates.map((c) => ({
          user_id: c.id,
          name: c.name,
          skills_bio: c.bio,
          looking_for: c.looking_for,
        }))
      )}`,
    ].join('\n');

    const generationConfig = {
      temperature: 0.25,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'object',
        properties: {
          matches: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                user_id: { type: 'string' },
                match_score: { type: 'integer' },
                matched_tags: {
                  type: 'array',
                  items: { type: 'string' },
                },
                match_reason: { type: 'string' },
                icebreaker: { type: 'string' },
              },
              required: ['user_id', 'match_score', 'matched_tags', 'match_reason', 'icebreaker'],
            },
          },
        },
        required: ['matches'],
      },
    };

    const primaryModel = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    let response;
    try {
      response = await ai.models.generateContent({
        model: primaryModel,
        contents: prompt,
        config: generationConfig,
      });
    } catch (apiErr) {
      if (
        primaryModel === 'gemini-2.5-flash' &&
        /NOT_FOUND|404|no longer available/i.test(String(apiErr?.message || ''))
      ) {
        response = await ai.models.generateContent({
          model: 'gemini-3.8-flash',
          contents: prompt,
          config: generationConfig,
        });
      } else {
        throw apiErr;
      }
    }

    const parsed = JSON.parse(response.text || '{"matches":[]}');
    const candidateMap = new Map(candidates.map((c) => [c.id, c]));
    const seen = new Set();

    // Hydrate full member & social profiles on backend
    const matches = (Array.isArray(parsed.matches) ? parsed.matches : [])
      .filter((item) => item && candidateMap.has(item.user_id) && !seen.has(item.user_id) && seen.add(item.user_id))
      .map((item) => {
        const profile = candidateMap.get(item.user_id);
        return {
          user_id: profile.id,
          match_score: Math.max(0, Math.min(100, Math.round(Number(item.match_score) || 0))),
          matched_tags: Array.isArray(item.matched_tags)
            ? item.matched_tags.slice(0, 5).map((t) => cleanStr(t, 32)).filter(Boolean)
            : [],
          match_reason: trimWords(item.match_reason, 12),
          icebreaker: trimWords(item.icebreaker, 15),
          name: profile.name,
          bio: profile.bio,
          looking_for: profile.looking_for,
          socials: {
            linkedin: profile.socials?.linkedin || '',
            youtube: profile.socials?.youtube || '',
            instagram: profile.socials?.instagram || '',
            github: profile.socials?.github || '',
          },
        };
      })
      .sort((a, b) => b.match_score - a.match_score);

    res.json({ matches });
  } catch (err) {
    console.error('Matchmaking error:', err);
    res.status(500).json({ error: err.message || 'Failed to compute AI matches.' });
  }
});

// Serve built Vite frontend in production
const distPath = path.join(__dirname, 'dist');
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

const PORT = Number(process.env.PORT) || 8080;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Event Matchmaker listening on http://0.0.0.0:${PORT}`);
});
