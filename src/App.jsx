import React, { useEffect, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowLeft,
  Check,
  Copy,
  Github,
  Instagram,
  Linkedin,
  Loader2,
  Maximize2,
  MessageSquareQuote,
  Pencil,
  Plus,
  QrCode,
  Search,
  Sparkles,
  UserPlus,
  Users,
  X,
  Youtube,
} from 'lucide-react';

const ROOM_REGEX = /^[A-Z0-9]{6}$/;

function extractRoomCode(input) {
  const raw = String(input || '').trim();
  if (!raw) return '';
  try {
    if (raw.includes('?')) {
      const url = new URL(raw, window.location.origin);
      const param = url.searchParams.get('room');
      if (param) return param.trim().toUpperCase().slice(0, 6);
    }
  } catch {
    // treat as plain room code
  }
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

function buildSocialUrl(platform, value) {
  const v = String(value || '').trim();
  if (!v) return '';
  if (/^https?:\/\//i.test(v)) return v;
  const clean = v.replace(/^@/, '').replace(/^\/+/, '');
  if (v.includes('.')) return `https://${v}`;
  switch (platform) {
    case 'linkedin':
      return `https://linkedin.com/in/${clean}`;
    case 'github':
      return `https://github.com/${clean}`;
    case 'youtube':
      return `https://youtube.com/@${clean}`;
    case 'instagram':
      return `https://instagram.com/${clean}`;
    default:
      return v;
  }
}

const SOCIAL_META = [
  { key: 'linkedin', label: 'LinkedIn', placeholder: 'linkedin.com/in/handle', Icon: Linkedin },
  { key: 'github', label: 'GitHub', placeholder: 'github username', Icon: Github },
  { key: 'youtube', label: 'YouTube', placeholder: '@channel or URL', Icon: Youtube },
  { key: 'instagram', label: 'Instagram', placeholder: '@handle or URL', Icon: Instagram },
];

function SocialLinks({ socials }) {
  if (!socials) return null;
  const active = SOCIAL_META.filter(({ key }) => socials[key]?.trim());
  if (active.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-1.5 pt-1">
      {active.map(({ key, label, Icon }) => (
        <a
          key={key}
          href={buildSocialUrl(key, socials[key])}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:border-indigo-500/60 hover:bg-slate-800 hover:text-white"
        >
          <Icon className="h-3.5 w-3.5 text-indigo-400" />
          {label}
        </a>
      ))}
    </div>
  );
}

const EMPTY_FORM = {
  name: '',
  bio: '',
  looking_for: '',
  socials: { linkedin: '', youtube: '', instagram: '', github: '' },
};

export default function App() {
  const [roomCode, setRoomCode] = useState(() => {
    const param = new URLSearchParams(window.location.search).get('room');
    const code = extractRoomCode(param);
    return ROOM_REGEX.test(code) ? code : '';
  });
  const [joinInput, setJoinInput] = useState('');
  const [homeError, setHomeError] = useState('');
  const [creatingRoom, setCreatingRoom] = useState(false);

  const [members, setMembers] = useState([]);
  const [memberId, setMemberId] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingProfile, setEditingProfile] = useState(false);
  const [submittingJoin, setSubmittingJoin] = useState(false);
  const [roomError, setRoomError] = useState('');

  const [search, setSearch] = useState('');
  const [matches, setMatches] = useState(null);
  const [matching, setMatching] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedIcebreaker, setCopiedIcebreaker] = useState('');
  const [qrExpanded, setQrExpanded] = useState(false);

  const shareUrl = roomCode ? `${window.location.origin}/?room=${roomCode}` : '';

  // Sync browser back/forward navigation
  useEffect(() => {
    const onPopState = () => {
      const code = extractRoomCode(new URLSearchParams(window.location.search).get('room'));
      setRoomCode(ROOM_REGEX.test(code) ? code : '');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const enterRoom = (code) => {
    const normalized = extractRoomCode(code);
    if (!ROOM_REGEX.test(normalized)) {
      setHomeError('Enter a valid 6-character alphanumeric room code.');
      return;
    }
    setHomeError('');
    setRoomError('');
    setMatches(null);
    setSearch('');
    const nextUrl = `${window.location.pathname}?room=${normalized}`;
    window.history.pushState({}, '', nextUrl);
    setRoomCode(normalized);
  };

  const leaveRoom = () => {
    window.history.pushState({}, '', window.location.pathname);
    setRoomCode('');
    setMembers([]);
    setMatches(null);
    setEditingProfile(false);
    setRoomError('');
  };

  const handleCreateRoom = async () => {
    setCreatingRoom(true);
    setHomeError('');
    try {
      const res = await fetch('/api/rooms', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create room.');
      enterRoom(data.roomCode);
    } catch (err) {
      setHomeError(err.message);
    } finally {
      setCreatingRoom(false);
    }
  };

  // Restore saved session for active room & poll live members
  useEffect(() => {
    if (!roomCode) return;

    const savedId = localStorage.getItem(`em_member_${roomCode}`) || '';
    setMemberId(savedId);

    let active = true;
    const fetchRoom = async (initial = false) => {
      try {
        const res = await fetch(`/api/rooms/${roomCode}`);
        const data = await res.json();
        if (!active || !res.ok) return;
        const list = Array.isArray(data.members) ? data.members : [];
        setMembers(list);

        if (initial && savedId) {
          const me = list.find((m) => m.id === savedId);
          if (me) {
            setForm({
              name: me.name || '',
              bio: me.bio || '',
              looking_for: me.looking_for || '',
              socials: {
                linkedin: me.socials?.linkedin || '',
                youtube: me.socials?.youtube || '',
                instagram: me.socials?.instagram || '',
                github: me.socials?.github || '',
              },
            });
          } else {
            localStorage.removeItem(`em_member_${roomCode}`);
            setMemberId('');
          }
        }
      } catch {
        // Ignore transient polling errors
      }
    };

    fetchRoom(true);
    const timer = setInterval(() => fetchRoom(false), 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [roomCode]);

  const currentMember = useMemo(
    () => members.find((m) => m.id === memberId) || null,
    [members, memberId]
  );

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) =>
      [
        m.name,
        m.bio,
        m.looking_for,
        m.socials?.linkedin,
        m.socials?.github,
        m.socials?.youtube,
        m.socials?.instagram,
      ]
        .filter(Boolean)
        .some((val) => val.toLowerCase().includes(q))
    );
  }, [members, search]);

  const handleJoinSubmit = async (e) => {
    e.preventDefault();
    setSubmittingJoin(true);
    setRoomError('');
    try {
      const res = await fetch(`/api/rooms/${roomCode}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, memberId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to join room.');

      localStorage.setItem(`em_member_${roomCode}`, data.member.id);
      setMemberId(data.member.id);
      setMembers(data.room.members || []);
      setEditingProfile(false);
    } catch (err) {
      setRoomError(err.message);
    } finally {
      setSubmittingJoin(false);
    }
  };

  const handleFindMatches = async () => {
    if (!currentMember) {
      setRoomError('Join the room first so AI can match your goals with attendees.');
      return;
    }
    setMatching(true);
    setRoomError('');
    try {
      const res = await fetch('/api/match', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomCode, userId: currentMember.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI matchmaking failed.');
      setMatches(data.matches || []);
    } catch (err) {
      setRoomError(err.message);
    } finally {
      setMatching(false);
    }
  };

  const copyText = async (text, onDone) => {
    try {
      await navigator.clipboard.writeText(text);
      onDone();
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      onDone();
    }
  };

  const handleCopyLink = () => {
    copyText(shareUrl, () => {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    });
  };

  const handleCopyIcebreaker = (id, text) => {
    copyText(text, () => {
      setCopiedIcebreaker(id);
      setTimeout(() => setCopiedIcebreaker(''), 2000);
    });
  };

  // HOME SCREEN
  if (!roomCode) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 px-4 py-10 flex flex-col justify-center">
        <div className="mx-auto w-full max-w-md space-y-6">
          <div className="text-center space-y-2.5">
            <div className="mx-auto inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-1 text-xs font-medium text-indigo-300">
              <QrCode className="h-3.5 w-3.5" />
              Live Hackathon & Meetup Networking
            </div>
            <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
              Event Matchmaker
            </h1>
            <p className="text-sm text-slate-400">
              Scan a room QR, share what you build & need, and let Gemini AI find your best collaborators instantly.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-xl backdrop-blur space-y-5">
            <button
              type="button"
              onClick={handleCreateRoom}
              disabled={creatingRoom}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3.5 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20 transition hover:bg-indigo-500 disabled:opacity-60 cursor-pointer"
            >
              {creatingRoom ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              Create Room
            </button>

            <div className="relative flex items-center">
              <div className="grow border-t border-slate-800" />
              <span className="mx-3 text-xs font-medium uppercase tracking-wider text-slate-500">
                or join with code
              </span>
              <div className="grow border-t border-slate-800" />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                enterRoom(joinInput);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={joinInput}
                onChange={(e) => setJoinInput(extractRoomCode(e.target.value))}
                placeholder="6-CHAR CODE"
                maxLength={6}
                className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-3 text-center font-mono text-base font-semibold tracking-widest text-white placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-xl border border-slate-700 bg-slate-800 px-5 py-3 text-sm font-semibold text-white transition hover:border-indigo-500/60 hover:bg-slate-700 cursor-pointer"
              >
                Join Room
              </button>
            </form>

            {homeError && (
              <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {homeError}
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ROOM VIEW
  const showJoinForm = !currentMember || editingProfile;
  const otherMemberCount = members.filter((m) => m.id !== currentMember?.id).length;

  return (
    <div className="min-h-screen bg-slate-950 pb-14">
      {/* Sticky Mobile Header */}
      <header className="sticky top-0 z-20 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3">
          <button
            type="button"
            onClick={leaveRoom}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 transition hover:text-white cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
            Switch Room
          </button>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              {members.length} {members.length === 1 ? 'member' : 'members'}
            </span>
            <span className="rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-0.5 font-mono text-xs font-bold tracking-wider text-indigo-300">
              #{roomCode}
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-5 px-4 pt-5">
        {/* QR Code & Share Card */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5">
          <div className="flex flex-col items-center gap-4 sm:flex-row">
            <button
              type="button"
              onClick={() => setQrExpanded(true)}
              title="Tap to enlarge QR code"
              className="group relative shrink-0 rounded-xl bg-white p-2.5 shadow-md transition hover:scale-[1.02] cursor-pointer"
            >
              <QRCodeSVG value={shareUrl} size={116} level="M" fgColor="#0f172a" bgColor="#ffffff" />
              <span className="absolute bottom-1.5 right-1.5 rounded-md bg-slate-900/80 p-1 text-white opacity-0 transition group-hover:opacity-100">
                <Maximize2 className="h-3 w-3" />
              </span>
            </button>

            <div className="w-full min-w-0 flex-1 space-y-2.5 text-center sm:text-left">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
                  Scan to Join Room #{roomCode}
                </p>
                <p className="mt-0.5 text-xs text-slate-400">
                  Point any phone camera at the QR code or share the invite link below.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1 truncate rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-300">
                  {shareUrl}
                </div>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-700 cursor-pointer"
                >
                  {copiedLink ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy Link
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </section>

        {roomError && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
            {roomError}
          </div>
        )}

        {/* Join / Profile Form */}
        {showJoinForm ? (
          <section className="rounded-2xl border border-indigo-500/30 bg-slate-900/80 p-4 sm:p-5">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <UserPlus className="h-4 w-4 text-indigo-400" />
                <h2 className="text-sm font-semibold text-white">
                  {currentMember ? 'Edit Your Profile' : 'Join This Networking Room'}
                </h2>
              </div>
              {currentMember && (
                <button
                  type="button"
                  onClick={() => setEditingProfile(false)}
                  className="text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>

            <form onSubmit={handleJoinSubmit} className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Name *</label>
                <input
                  required
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Alex Rivera"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="grid gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Skills & Bio *
                  </label>
                  <textarea
                    required
                    rows={3}
                    value={form.bio}
                    onChange={(e) => setForm({ ...form, bio: e.target.value })}
                    placeholder="Full-stack TypeScript, React, Python, built 2 AI agents..."
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Looking For *
                  </label>
                  <textarea
                    required
                    rows={3}
                    value={form.looking_for}
                    onChange={(e) => setForm({ ...form, looking_for: e.target.value })}
                    placeholder="Product designer or ML engineer for a health-tech hackathon team..."
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-400">
                  Social Profiles (optional)
                </label>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {SOCIAL_META.map(({ key, label, placeholder, Icon }) => (
                    <div key={key} className="relative">
                      <Icon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                      <input
                        type="text"
                        aria-label={label}
                        value={form.socials[key]}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            socials: { ...form.socials, [key]: e.target.value },
                          })
                        }
                        placeholder={`${label}: ${placeholder}`}
                        className="w-full rounded-xl border border-slate-800 bg-slate-950 py-2 pl-9 pr-3 text-xs text-white placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={submittingJoin}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20 transition hover:bg-indigo-500 disabled:opacity-60 cursor-pointer"
              >
                {submittingJoin && <Loader2 className="h-4 w-4 animate-spin" />}
                {currentMember ? 'Save Profile Changes' : 'Join Room & Unlock AI Matching'}
              </button>
            </form>
          </section>
        ) : (
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 px-4 py-3">
            <div className="min-w-0">
              <p className="text-xs text-slate-400">
                Joined as <span className="font-semibold text-white">{currentMember.name}</span>
              </p>
              <p className="truncate text-xs text-slate-500">
                Looking for: {currentMember.looking_for}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setEditingProfile(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700 cursor-pointer"
            >
              <Pencil className="h-3.5 w-3.5" />
              Edit Profile
            </button>
          </section>
        )}

        {/* AI Matchmaking Action & Results */}
        <section className="space-y-3">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-amber-400" />
                Gemini AI Matchmaker
              </h2>
              <p className="text-xs text-slate-400">
                {!currentMember
                  ? 'Complete your profile above to unlock AI matchmaking.'
                  : otherMemberCount === 0
                  ? 'Waiting for at least 1 other attendee to join this room.'
                  : 'Ranks room members against what you are looking for + crafts instant icebreakers.'}
              </p>
            </div>

            <button
              type="button"
              onClick={handleFindMatches}
              disabled={matching || !currentMember || otherMemberCount === 0}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20 transition hover:from-indigo-500 hover:to-violet-500 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
            >
              {matching ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Finding Matches...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Find AI Matches
                </>
              )}
            </button>
          </div>

          {matches !== null && (
            <div className="space-y-3 pt-1">
              {matches.length === 0 ? (
                <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5 text-center text-xs text-slate-400">
                  No other members in the room yet. Share the QR code above to invite people!
                </div>
              ) : (
                matches.map((m) => {
                  const scoreStyle =
                    m.match_score >= 80
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : m.match_score >= 60
                      ? 'border-indigo-500/40 bg-indigo-500/15 text-indigo-300'
                      : 'border-amber-500/40 bg-amber-500/15 text-amber-300';

                  return (
                    <div
                      key={m.user_id}
                      className="rounded-2xl border border-indigo-500/30 bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950/30 p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="text-base font-semibold text-white">{m.name}</h3>
                          <p className="mt-0.5 text-xs font-medium text-indigo-300">
                            {m.match_reason}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-bold ${scoreStyle}`}
                        >
                          {m.match_score}% Match
                        </span>
                      </div>

                      {m.matched_tags?.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {m.matched_tags.map((tag, i) => (
                            <span
                              key={`${tag}-${i}`}
                              className="rounded-md bg-indigo-500/15 px-2 py-0.5 text-[11px] font-medium text-indigo-200"
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="grid gap-2 text-xs text-slate-300 sm:grid-cols-2">
                        <div className="rounded-xl bg-slate-950/60 p-2.5">
                          <span className="font-semibold text-slate-400">Skills/Bio: </span>
                          {m.bio}
                        </div>
                        <div className="rounded-xl bg-slate-950/60 p-2.5">
                          <span className="font-semibold text-slate-400">Looking for: </span>
                          {m.looking_for}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-2">
                        <div className="flex items-start gap-2 min-w-0">
                          <MessageSquareQuote className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                          <p className="text-xs italic text-amber-100">“{m.icebreaker}”</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopyIcebreaker(m.user_id, m.icebreaker)}
                          className="shrink-0 rounded-lg bg-slate-900/80 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-900 cursor-pointer"
                        >
                          {copiedIcebreaker === m.user_id ? 'Copied!' : 'Copy'}
                        </button>
                      </div>

                      <SocialLinks socials={m.socials} />
                    </div>
                  );
                })
              )}
            </div>
          )}
        </section>

        {/* Live Room Directory + Search */}
        <section className="space-y-3 pt-2">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Users className="h-4 w-4 text-indigo-400" />
              Live Room Members ({members.length})
            </h2>

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search skills, goals, names..."
                className="w-full rounded-xl border border-slate-800 bg-slate-900 py-2 pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          {filteredMembers.length === 0 ? (
            <div className="rounded-2xl border border-slate-800/80 bg-slate-900/40 p-8 text-center text-xs text-slate-500">
              {members.length === 0
                ? 'Be the first to join this room using the form above!'
                : 'No members match your search query.'}
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {filteredMembers.map((member) => {
                const isMe = member.id === currentMember?.id;
                return (
                  <article
                    key={member.id}
                    className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-semibold text-sm text-white truncate">{member.name}</h3>
                        {isMe && (
                          <span className="rounded-full bg-indigo-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-indigo-300">
                            You
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-300 leading-relaxed">{member.bio}</p>

                      <div className="rounded-xl border border-slate-800/90 bg-slate-950/70 px-3 py-2 text-xs">
                        <span className="font-semibold text-indigo-400">Looking for: </span>
                        <span className="text-slate-300">{member.looking_for}</span>
                      </div>
                    </div>

                    <SocialLinks socials={member.socials} />
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* Enlarged QR Modal for Big Screen / Mobile Scanning */}
      {qrExpanded && (
        <div
          onClick={() => setQrExpanded(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-3xl border border-slate-800 bg-slate-900 p-6 text-center space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <span className="font-mono text-sm font-bold text-indigo-300">ROOM #{roomCode}</span>
              <button
                type="button"
                onClick={() => setQrExpanded(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mx-auto inline-block rounded-2xl bg-white p-4">
              <QRCodeSVG value={shareUrl} size={220} level="M" fgColor="#0f172a" bgColor="#ffffff" />
            </div>
            <p className="font-mono text-xs break-all text-slate-400">{shareUrl}</p>
          </div>
        </div>
      )}
    </div>
  );
}
