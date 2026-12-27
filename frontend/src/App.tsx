import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Bell,
  ChevronDown,
  ChevronRight,
  Clock3,
  Flame,
  MessageCircle,
  MoreHorizontal,
  Radio,
  Send,
  ShieldCheck,
  Sparkles,
  Trophy,
  Users,
  Wifi,
  Play,
  Pause,
  SkipForward,
  RefreshCw,
} from 'lucide-react';
import { formatOvers, nextPredictionOver } from './utils';
import {
  API_BASE as API,
  WS_BASE,
  getDemoMatch,
  getChatMessages,
  getLeaderboard,
} from './services/api';
import { useMatchStore } from './store/useMatchStore';
import type { Ball } from './types/match';
import { TeamComparisonChart } from './components/TeamComparisonChart';
import { australiaBowlers, firstInnings, indiaBatters } from './data/demoScorecard';
export default function App() {
  const match = useMatchStore((s) => s.match);
  const balls = useMatchStore((s) => s.balls);
  const setMatch = useMatchStore((s) => s.setMatch);
  const resetMatch = useMatchStore((s) => s.resetMatch);
  const replayBalls = useMatchStore((s) => s.replay);
  const appendBall = useMatchStore((s) => s.appendBall);
  const updateCommentary = useMatchStore((s) => s.updateCommentary);
  const matchQuery = useQuery({
    queryKey: ['match', 'demo'],
    queryFn: getDemoMatch,
    staleTime: Infinity,
  });
  const [tab, setTab] = useState('Overview');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [chat, setChat] = useState<any[]>([]);
  const [message, setMessage] = useState('');
  const [token, setToken] = useState(localStorage.getItem('kb-token') || '');
  const [user, setUser] = useState<any>(JSON.parse(localStorage.getItem('kb-user') || 'null'));
  const [followed, setFollowed] = useState(localStorage.getItem('kb-follow-demo') === 'true');
  const [connected, setConnected] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState('login');
  const [notice, setNotice] = useState('');
  const [choice, setChoice] = useState('');
  const [lockedOver, setLockedOver] = useState<number | null>(null);
  const [submittingPrediction, setSubmittingPrediction] = useState(false);
  const [leaderboard, setLeaderboard] = useState<any[]>([]);
  const [adminStats, setAdminStats] = useState<any>(null);
  const chatEnd = useRef<HTMLDivElement>(null);
  async function toggleFollow() {
    const next = !followed;
    setFollowed(next);
    localStorage.setItem('kb-follow-demo', String(next));
    if (next && typeof Notification !== 'undefined' && Notification.permission === 'default') {
      try {
        await Notification.requestPermission();
      } catch {
        // Following the match remains available when browser alerts are unavailable.
      }
    }
    setNotice(
      next ? 'Following this match. Wicket and result alerts are enabled.' : 'Match alerts paused'
    );
  }
  function logout() {
    localStorage.removeItem('kb-token');
    localStorage.removeItem('kb-user');
    setUser(null);
    setToken('');
  }
  useEffect(() => {
    if (matchQuery.data) {
      const current = useMatchStore.getState().match;
      if (!current || current.cycle !== matchQuery.data.cycle) resetMatch(matchQuery.data);
      else if (matchQuery.data.lastSeq >= current.lastSeq) setMatch(matchQuery.data);
    }
    getChatMessages()
      .then((x) =>
        setChat((current) => {
          const byId = new Map(x.messages.map((message) => [message.id, message]));
          for (const message of current) byId.set(message.id, message);
          return [...byId.values()]
            .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
            .slice(-100);
        })
      )
      .catch(() => {});
  }, [matchQuery.data, resetMatch, setMatch]);
  useEffect(() => {
    if (user?.role !== 'admin' || !token) {
      setAdminStats(null);
      return;
    }
    const load = () =>
      fetch(API + '/api/admin/stats', { headers: { Authorization: `Bearer ${token}` } })
        .then((r) => (r.ok ? r.json() : null))
        .then(setAdminStats)
        .catch(() => setAdminStats(null));
    void load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [user, token]);
  useEffect(() => {
    let ws: WebSocket | undefined, retry: any;
    let seq = useMatchStore.getState().balls.at(-1)?.seq || 0;
    let cycle = useMatchStore.getState().match?.cycle;
    const connect = () => {
      ws = new WebSocket(`${WS_BASE}/ws?matchId=demo&since=${seq}`);
      ws.onopen = () => setConnected(true);
      ws.onmessage = (e) => {
        const d = JSON.parse(e.data);
        if (d.type === 'replay') {
          if (cycle !== undefined && cycle !== d.match?.cycle) setChat([]);
          cycle = d.match?.cycle;
          const last = seq;
          const missed = d.balls.filter((b: Ball) => b.seq > last);
          replayBalls(missed, d.match, last);
          if (missed.length) seq = Math.max(seq, ...missed.map((b: Ball) => b.seq));
          else
            seq = Math.max(
              seq,
              useMatchStore.getState().balls.at(-1)?.seq || 0,
              d.match?.lastSeq || 0
            );
          getChatMessages()
            .then((data) =>
              setChat((current) => {
                const byId = new Map(data.messages.map((message) => [message.id, message]));
                for (const message of current) byId.set(message.id, message);
                return [...byId.values()]
                  .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
                  .slice(-100);
              })
            )
            .catch(() => {});
        } else if (d.type === 'ball') {
          if (d.ball.seq > seq) {
            seq = d.ball.seq;
            appendBall(d.ball, d.match);
            if (
              followed &&
              typeof Notification !== 'undefined' &&
              Notification.permission === 'granted' &&
              (d.ball.wicket || d.match.status === 'COMPLETE')
            )
              new Notification(d.ball.wicket ? 'Wicket!' : 'Match complete', {
                body: d.ball.commentary,
              });
          } else setMatch(d.match);
        } else if (d.type === 'match-restarted') {
          cycle = d.match?.cycle;
          resetMatch(d.match);
          seq = Math.max(seq, d.lastSeq || d.match?.lastSeq || 0);
          setChat([]);
          setChoice('');
          setLockedOver(null);
          setLeaderboard([]);
        } else if (d.type === 'commentary') updateCommentary(d.seq, d.commentary);
        else if (d.type === 'chat')
          setChat((p) =>
            p.some((message) => message.id === d.message.id) ? p : [...p, d.message].slice(-100)
          );
      };
      ws.onclose = () => {
        setConnected(false);
        retry = setTimeout(connect, 1500);
      };
    };
    connect();
    return () => {
      ws?.close();
      clearTimeout(retry);
    };
  }, [appendBall, followed, replayBalls, resetMatch, setMatch, updateCommentary]);
  useEffect(() => {
    chatEnd.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chat]);
  const latest = balls.slice(-7).reverse();
  const currentOver = Math.floor((match?.legal || 0) / 6);
  const currentOverBalls = balls.filter((ball) => ball.over === currentOver);
  const lastWicketIndex = balls.reduce(
    (lastIndex, ball, index) => (ball.wicket ? index : lastIndex),
    -1
  );
  const partnershipBalls = balls.slice(lastWicketIndex + 1);
  const partnershipRuns = partnershipBalls.reduce(
    (total, ball) => total + ball.runs + ball.extras,
    0
  );
  const partnershipLegalBalls = partnershipBalls.filter((ball) => ball.legal).length;
  const recentBalls = balls.slice(-18);
  const recentLegalBalls = recentBalls.filter((ball) => ball.legal).length;
  const recentRunRate = recentLegalBalls
    ? (
        (recentBalls.reduce((total, ball) => total + ball.runs + ball.extras, 0) * 6) /
        recentLegalBalls
      ).toFixed(1)
    : null;
  const nextOver = nextPredictionOver(match?.legal || 0);
  const locked = lockedOver === nextOver;
  const predictionClosed =
    match?.status === 'COMPLETE' || balls.some((b) => b.over + 1 === nextOver);
  const completedOvers = Math.floor((match?.legal || 0) / 6);
  const oversText = formatOvers(match?.legal || 0);
  useEffect(() => {
    setChoice('');
    setLockedOver(null);
    if (!token || match?.status === 'COMPLETE') return;
    let active = true;
    fetch(`${API}/api/matches/demo/predictions/mine`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((response) => response.json())
      .then((data) => {
        if (!active) return;
        const saved = data.predictions?.find(
          (prediction: { innings: number; over: number }) =>
            prediction.innings === (match?.innings || 2) && prediction.over === nextOver
        );
        if (saved) {
          setChoice(saved.bucket);
          setLockedOver(nextOver);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [token, nextOver, match?.innings, match?.status]);
  useEffect(() => {
    let active = true;
    getLeaderboard()
      .then((data) => {
        if (active) setLeaderboard(data.leaderboard);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [completedOvers]);
  
const stats = useMemo(() => {
  const s = new Map<
    string,
    { runs: number; balls: number; fours: number; sixes: number }
  >();

  balls.forEach((b) => {
    const x = s.get(b.batter) || {
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
    };

    // Only batter-scored runs count toward individual runs.
    const batterRuns = b.batterRuns ?? b.runs;

    x.runs += batterRuns;

    // A batter faces a no-ball, but not a wide.
    if (b.kind !== 'WIDE') {
      x.balls++;
    }

    if (batterRuns === 4) x.fours++;
    if (batterRuns === 6) x.sixes++;

    s.set(b.batter, x);
  });

  return [...s.entries()].map(([name, x]) => ({
    name,
    ...x,
    sr: x.balls
      ? ((x.runs / x.balls) * 100).toFixed(1)
      : '0.0',
  }));
}, [balls]);

  const indiaBattingRows = indiaBatters.map((name) => {
    const batterStats = stats.find((item) => item.name === name);
    const dismissal = balls.find((ball) => ball.wicket && ball.batter === name);
    const isAtCrease = name === match?.striker || name === match?.nonStriker;
    return {
      name,
      runs: batterStats?.runs || 0,
      balls: batterStats?.balls || 0,
      fours: batterStats?.fours || 0,
      sixes: batterStats?.sixes || 0,
      strikeRate: batterStats?.sr || '0.0',
      howOut: dismissal
        ? `out b ${dismissal.bowler}`
        : batterStats || isAtCrease
          ? 'not out'
          : 'did not bat',
    };
  });
  const australiaBowlingRows = australiaBowlers.map((name) => {
    const deliveries = balls.filter((ball) => ball.bowler === name);
    const legalBalls = deliveries.filter((ball) => ball.legal).length;
    const conceded = deliveries.reduce((total, ball) => total + ball.runs + ball.extras, 0);
    return {
      name,
      overs: formatOvers(legalBalls),
      runs: conceded,
      wickets: deliveries.filter((ball) => ball.wicket).length,
      economy: legalBalls ? ((conceded / legalBalls) * 6).toFixed(1) : '0.0',
    };
  });
  let runningTotal = 0;
  let wicketNumber = 0;
  const fallOfWickets = balls.flatMap((ball) => {
    runningTotal += ball.runs + ball.extras;
    if (!ball.wicket) return [];
    wicketNumber += 1;
    return [`${runningTotal}/${wicketNumber} ${ball.batter} (${ball.over + 1}.${ball.ball})`];
  });
  async function ask(q = question) {
    if (!q.trim()) return;
    setQuestion(q);
    setAnswer('Thinking through the innings…');
    try {
      const r = await fetch(API + '/api/matches/demo/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q }),
      });
      setAnswer((await r.json()).answer);
    } catch {
      setAnswer('Match assistant is reconnecting. Please try again.');
    }
  }
  async function sendChat(e: any) {
    e.preventDefault();
    if (!message.trim() || !token) {
      setNotice(token ? 'Write a message first' : 'Sign in to join the chat');
      return;
    }
    try {
      const r = await fetch(API + '/api/matches/demo/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ text: message }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error);
      setMessage('');
      setChat((current) => (current.some((item) => item.id === d.id) ? current : [...current, d]));
    } catch (err: any) {
      setNotice(err.message);
    }
  }
  async function auth(e: any) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget),
      payload = Object.fromEntries(fd.entries());
    try {
      const r = await fetch(API + `/api/auth/${authMode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error);
      setToken(d.token);
      setUser(d.user);
      localStorage.setItem('kb-token', d.token);
      localStorage.setItem('kb-user', JSON.stringify(d.user));
      setAuthOpen(false);
      setNotice(`Welcome, ${d.user.name}`);
    } catch (err: any) {
      setNotice(err.message);
    }
  }
  async function predict() {
    if (!token) {
      setNotice('Sign in to make a prediction');
      return;
    }
    if (!choice) return;
    setSubmittingPrediction(true);
    try {
      const r = await fetch(API + '/api/matches/demo/predictions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ innings: match?.innings || 2, over: nextOver, bucket: choice }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error);
      setLockedOver(nextOver);
      setNotice('Prediction locked in — good luck!');
      getLeaderboard()
        .then((data) => setLeaderboard(data.leaderboard))
        .catch(() => {});
    } catch (e: any) {
      setNotice(e.message);
    } finally {
      setSubmittingPrediction(false);
    }
  }
  async function adminAction(action: string) {
    try {
      const r = await fetch(API + '/api/matches/demo/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error);
      setAdminStats((s: any) => ({ ...s, ...d }));
      setNotice(
        action === 'restart'
          ? 'Match restarted'
          : action === 'step'
            ? 'Delivery generated'
            : `Simulator ${d.running ? 'running' : 'paused'}`
      );
    } catch (e: any) {
      setNotice(e.message);
    }
  }
  const nav = [
    'Overview',
    'Scorecard',
    'Commentary',
    'Predictions',
    'Leaderboard',
    'Fan chat',
    'Ask AI',
    ...(user?.role === 'admin' ? ['Admin'] : []),
  ];
  const colors = ['#d2ff3b', '#36d7ae', '#8475ff', '#ffad55', '#fb7185'];
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            k<span>•</span>
          </div>
          <div>
            <b>krikbuzz</b>
            <small>LIVE SPORTS</small>
          </div>
        </div>
        <div className="side-label">MENU</div>
        <button
          className={`side-link ${tab === 'Overview' ? 'active' : ''}`}
          onClick={() => setTab('Overview')}
        >
          <Activity size={17} /> Match centre
        </button>
        <button className="side-link" onClick={() => setTab('Predictions')}>
          <BarChart3 size={17} /> Predictions
        </button>
        <button className="side-link" onClick={() => setTab('Leaderboard')}>
          <Trophy size={17} /> Leaderboard
        </button>
        <button className="side-link" onClick={() => setTab('Fan chat')}>
          <MessageCircle size={17} /> Fan community
        </button>
        <div className="sidebar-spacer" />
        <div className="side-mini">
          <div className="live-dot" />
          DEMO MATCH {match?.status !== 'COMPLETE' ? 'IS LIVE' : 'IS COMPLETE'} <span>•••</span>
        </div>
        <div className="profile-row">
          <div className="avatar">{user?.name?.[0] || 'G'}</div>
          <div>
            <b>{user?.name || 'Guest fan'}</b>
            <small>{user ? 'Match day member' : 'Watching as guest'}</small>
          </div>
          <button className="profile-menu" aria-label="Sign out" onClick={logout}>
            <MoreHorizontal size={17} />
          </button>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <div className="crumb">
            CRICKET <ChevronRight size={12} /> <b>INDIA TOUR OF AUSTRALIA</b>
          </div>
          <div className="top-actions">
            <span
              className={`connection ${connected ? 'connection-online' : 'connection-offline'}`}
            >
              <Wifi size={14} /> {connected ? 'Live connection' : 'Reconnecting'}
            </span>
            <button
              className={`icon-btn ${followed ? 'following' : ''}`}
              aria-label={followed ? 'Pause match alerts' : 'Enable match alerts'}
              title={followed ? 'Pause match alerts' : 'Enable match alerts'}
              onClick={() => void toggleFollow()}
            >
              <Bell size={17} />
              {followed && <i />}
            </button>
            {user ? (
              <button className="account" onClick={logout}>
                <span className="avatar tiny">{user.name?.[0]}</span>
                {user.name}
                <ChevronDown size={14} />
              </button>
            ) : (
              <button className="sign-in" onClick={() => setAuthOpen(true)}>
                Sign in <ChevronRight size={14} />
              </button>
            )}
          </div>
        </header>
        <section className="page-heading">
          <div>
            <div className="eyebrow">
              <span /> MATCH CENTRE <span className="slash">/</span> MEN'S T20 INTERNATIONAL
            </div>
            <h1>
              India <em>vs</em> Australia
            </h1>
            <p>
              2nd T20I <span>·</span> Narendra Modi Stadium, Ahmedabad <span>·</span> Today, 7:00 PM
              IST
            </p>
          </div>
          <button
            className={`follow ${followed ? 'following' : ''}`}
            onClick={() => void toggleFollow()}
          >
            <Bell size={15} /> {followed ? 'Following' : 'Follow match'}
          </button>
        </section>
        <section className="score-card">
          <div className="score-top">
            <div className="live-pill">
              <span /> {match?.status !== 'COMPLETE' ? 'LIVE NOW' : 'MATCH COMPLETE'}
            </div>
            <button className="innings-switch" onClick={() => setTab('Scorecard')}>
              2ND INNINGS <ChevronDown size={13} />
            </button>
            <div className="broadcast">
              <Radio size={14} />{' '}
              {match?.status !== 'COMPLETE' ? 'BROADCASTING LIVE' : 'FINAL SCORE'} <span>•••</span>
            </div>
          </div>
          <div className="score-main">
            <div className="team-block">
              <div className="flag india">IND</div>
              <div>
                <div className="team-name">
                  India <span>IND</span>
                </div>
                <div className="batting-label">
                  <span /> BATTING
                </div>
              </div>
            </div>
            <div className="score-center">
              <div className="score-line">
                <strong>
                  {matchQuery.isLoading ? '—' : (match?.total ?? 0)}
                  <sup>/{match?.wickets ?? 0}</sup>
                </strong>
                <span className="overs">({oversText} ov)</span>
              </div>
              <div className="innings-note">
                2ND INNINGS <span>·</span> TARGET {match?.target ?? 188}
              </div>
            </div>
            <div className="team-block team-away">
              <div className="flag australia">AUS</div>
              <div>
                <div className="team-name">
                  Australia <span>AUS</span>
                </div>
                <div className="target-line">
                  1ST INNINGS <b>187/6</b> <small>(20 ov)</small>
                </div>
              </div>
            </div>
          </div>
          <div className="score-bottom">
            <div className="score-stat">
              <span>RUN RATE</span>
              <b>{match?.runRate?.toFixed?.(2) || '0.00'}</b>
              <small>rpo</small>
            </div>
            <div className="score-stat">
              <span>REQUIRED RATE</span>
              <b>{match?.requiredRate || '0.00'}</b>
              <small>rpo</small>
            </div>
            <div className="chase-track">
              <div className="track-head">
                <span>
                  INDIA NEEDS{' '}
                  <b>{Math.max(0, (match?.target || 188) - (match?.total || 0))} RUNS</b> FROM{' '}
                  {Math.max(0, 120 - (match?.legal || 0))} BALLS
                </span>
                <span>
                  CRR <b>{match?.runRate?.toFixed?.(2) || '0.00'}</b>
                </span>
              </div>
              <div className="track">
                <i
                  style={{
                    width: `${Math.min(100, ((match?.total || 0) / (match?.target || 188)) * 100)}%`,
                  }}
                />
                <span />
              </div>
              <div className="track-foot">
                <span>0</span>
                <span>TARGET {match?.target || 188}</span>
              </div>
            </div>
            <div className="win-prob">
              <div className="donut">
                <b>
                  {match?.target
                    ? Math.max(3, Math.min(97, Math.round((match.total / match.target) * 100)))
                    : 0}
                  <small>%</small>
                </b>
              </div>
              <div>
                <span>WIN PROBABILITY</span>
                <b>INDIA</b>
              </div>
            </div>
          </div>
        </section>
        <div className="tabs-wrap">
          <nav className="tabs">
            {nav.map((x, i) => (
              <button key={x} className={tab === x ? 'selected' : ''} onClick={() => setTab(x)}>
                {i === 3 && <Sparkles size={14} />}
                {x}
                {x === 'Fan chat' && <span className="tab-count">{chat.length}</span>}
              </button>
            ))}
          </nav>
          <div className="tab-extra">
            <span>
              <span className="live-dot" /> {clientsText()}
            </span>
            <MoreHorizontal size={18} aria-hidden="true" />
          </div>
        </div>
        <div className="content-grid">
          <div className="primary-col">
            {tab === 'Overview' && (
              <>
                <section className="panel batters-panel">
                  <div className="panel-title">
                    <div>
                      <h2>At the crease</h2>
                      <p>Current batting partnership</p>
                    </div>
                    <button className="subtle-btn" onClick={() => setTab('Scorecard')}>
                      FULL SCORECARD <ChevronRight size={13} />
                    </button>
                  </div>
                  <div className="batter-grid">
                    {[match?.striker || 'Suryakumar Yadav', match?.nonStriker || 'Rinku Singh'].map(
                      (n, i) => {
                        const s = stats.find((x) => x.name === n);
                        return (
                          <div className="batter-card" key={n}>
                            <div className="player-avatar" style={{ background: colors[i] }}>
                              {n
                                .split(' ')
                                .map((a) => a[0])
                                .join('')
                                .slice(0, 2)}
                            </div>
                            <div className="batter-info">
                              <div className="batter-name">
                                {n} {i === 0 && <span className="strike-icon">✦</span>}
                              </div>
                              <div className="bat-role">
                                {i === 0 ? 'STRIKER' : 'NON-STRIKER'} {i === 0 && <span>•</span>}{' '}
                                {i === 0 ? 'ON STRIKE' : ''}
                              </div>
                            </div>
                            <div className="bat-score">
                              <b>
                                {s?.runs ?? 0}
                                <small>*</small>
                              </b>
                              <span>{s?.balls ?? 0} balls</span>
                            </div>
                            <div className="bat-stat">
                              <span>4s</span>
                              <b>{s?.fours ?? 0}</b>
                            </div>
                            <div className="bat-stat">
                              <span>6s</span>
                              <b>{s?.sixes ?? 0}</b>
                            </div>
                            <div className="bat-stat">
                              <span>SR</span>
                              <b>{s?.sr ?? '0.0'}</b>
                            </div>
                          </div>
                        );
                      }
                    )}
                  </div>
                  <div className="bowler-line">
                    <div className="bowler-icon">♦</div>
                    <div>
                      <span>CURRENT BOWLER</span>
                      <b>{match?.bowler || 'Mitchell Starc'}</b>
                    </div>
                    <div className="bowler-stat">
                      <span>OVERS</span>
                      <b>
                        {australiaBowlingRows.find((bowler) => bowler.name === match?.bowler)
                          ?.overs || '0.0'}
                      </b>
                    </div>
                    <div className="bowler-stat">
                      <span>RUNS</span>
                      <b>
                        {australiaBowlingRows.find((bowler) => bowler.name === match?.bowler)
                          ?.runs || 0}
                      </b>
                    </div>
                    <div className="bowler-stat">
                      <span>WICKETS</span>
                      <b>
                        {australiaBowlingRows.find((bowler) => bowler.name === match?.bowler)
                          ?.wickets || 0}
                      </b>
                    </div>
                    <div className="bowler-stat">
                      <span>ECON</span>
                      <b>
                        {australiaBowlingRows.find((bowler) => bowler.name === match?.bowler)
                          ?.economy || '0.0'}
                      </b>
                    </div>
                  </div>
                </section>
                <section className="panel over-panel">
                  <div className="panel-title">
                    <div>
                      <h2>Over by over</h2>
                      <p>
                        Ball-by-ball breakdown <span className="fresh">● LIVE</span>
                      </p>
                    </div>
                    <button className="subtle-btn" onClick={() => setTab('Commentary')}>
                      VIEW COMMENTARY <ChevronRight size={13} />
                    </button>
                  </div>
                  <div className="current-over">
                    <div>
                      <span>CURRENT OVER</span>
                      <b>OVER {currentOver + 1}</b>
                    </div>
                    <div className="ball-chips">
                      {currentOverBalls.reverse().map((b, i) => (
                        <div className={`ball-chip ${b.kind.toLowerCase()}`} key={b.seq}>
                          <span>
                            {b.wicket
                              ? 'W'
                              : b.kind === 'FOUR'
                                ? '4'
                                : b.kind === 'SIX'
                                  ? '6'
                                  : b.runs + b.extras}
                          </span>
                        </div>
                      ))}
                      {!latest.length && (
                        <span className="waiting">Waiting for the next delivery…</span>
                      )}
                    </div>
                    <div className="over-total">
                      <span>THIS OVER</span>
                      <b>
                        {currentOverBalls.reduce(
                          (total, ball) => total + ball.runs + ball.extras,
                          0
                        )}
                        <small> runs</small>
                      </b>
                    </div>
                    <button
                      className="arrow-circle"
                      aria-label="Open commentary"
                      onClick={() => setTab('Commentary')}
                    >
                      <ChevronRight size={16} />
                    </button>
                  </div>
                  <div className="last-play">
                    <div className={`play-icon ${latest[0]?.kind.toLowerCase() || ''}`}>
                      {latest[0]?.kind === 'WICKET'
                        ? 'W'
                        : latest[0]?.kind === 'FOUR'
                          ? '4'
                          : latest[0]?.kind === 'SIX'
                            ? '6'
                            : '✦'}
                    </div>
                    <div>
                      <span>
                        LAST BALL{' '}
                        <b>
                          {latest[0] ? `${Math.floor(latest[0].over || 0)}.${latest[0].ball}` : '—'}
                        </b>
                      </span>
                      <b>{latest[0]?.commentary || 'Match feed is connecting…'}</b>
                    </div>
                    <span className="ai-label">
                      <Sparkles size={12} /> AI INSIGHT
                    </span>
                  </div>
                </section>
                <section className="panel insight-panel">
                  <div className="panel-title">
                    <div>
                      <h2>Match pulse</h2>
                      <p>The little things shifting the game</p>
                    </div>
                    <span className="updated">
                      <span /> {match?.status !== 'COMPLETE' ? 'UPDATING LIVE' : 'MATCH COMPLETE'}
                    </span>
                  </div>
                  <div className="pulse-grid">
                    <div className="pulse-item">
                      <span className="pulse-icon green">
                        <ArrowUpRight size={15} />
                      </span>
                      <div>
                        <small>RUN RATE MOMENTUM</small>
                        <b>
                          {recentRunRate
                            ? `${recentRunRate} runs per over`
                            : 'Waiting for deliveries'}
                        </b>
                        <span>
                          {recentRunRate
                            ? 'Recent scoring rate from tracked balls'
                            : 'Recent scoring rate appears after play starts'}
                        </span>
                      </div>
                    </div>
                    <div className="pulse-item">
                      <span className="pulse-icon purple">
                        <Flame size={15} />
                      </span>
                      <div>
                        <small>PARTNERSHIP</small>
                        <b>
                          {partnershipRuns} runs <i>· {partnershipLegalBalls} balls</i>
                        </b>
                        <span>Yadav & Singh looking settled</span>
                      </div>
                    </div>
                    <div className="pulse-item">
                      <span className="pulse-icon orange">
                        <ShieldCheck size={15} />
                      </span>
                      <div>
                        <small>WIN PROBABILITY</small>
                        <b>
                          India{' '}
                          {match?.total
                            ? Math.max(3, Math.min(97, Math.round((match.total / 188) * 100)))
                            : 7}
                          % <i className="neutral">↑ trending</i>
                        </b>
                        <span>Australia 187/6 · target 188</span>
                      </div>
                    </div>
                  </div>
                </section>
                <TeamComparisonChart balls={balls} />
              </>
            )}
            {tab === 'Commentary' && (
              <section className="panel">
                <div className="panel-title">
                  <div>
                    <h2>Ball-by-ball</h2>
                    <p>Every moment, as it happens</p>
                  </div>
                  <span className="updated">
                    <span /> {match?.status !== 'COMPLETE' ? 'LIVE FEED' : 'FINAL FEED'}
                  </span>
                </div>
                <div className="commentary-list">
                  {[...balls].reverse().map((b) => (
                    <div className="commentary-row" key={b.seq}>
                      <b className="comm-over">
                        {b.over}.{b.ball}
                      </b>
                      <span className={`comm-result ${b.kind.toLowerCase()}`}>
                        {b.kind === 'WICKET' ? 'W' : b.runs + b.extras}
                      </span>
                      <div>
                        <b>
                          {b.batter} <span className="muted">to</span> {b.bowler}
                        </b>
                        <p>{b.commentary}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
            {tab === 'Scorecard' && (
              <div className="scorecard-stack">
                <section className="panel">
                  <div className="panel-title scorecard-innings-title">
                    <div>
                      <h2>1st innings · {firstInnings.team}</h2>
                      <p>
                        {firstInnings.total}/{firstInnings.wickets} ({firstInnings.overs} ov)
                      </p>
                    </div>
                    <span className="prediction-tag">
                      DEMO SCORECARD · TARGET {firstInnings.total + 1}
                    </span>
                  </div>
                  <div className="scorecard-scroll">
                    <div className="table scorecard-batting-table">
                      <div className="table-head">
                        <span>BATTER</span>
                        <span>HOW OUT</span>
                        <span>R</span>
                        <span>B</span>
                        <span>4s</span>
                        <span>6s</span>
                        <span>SR</span>
                      </div>
                      {firstInnings.batting.map((player) => (
                        <div className="table-row" key={player.name}>
                          <b>{player.name}</b>
                          <span>{player.howOut}</span>
                          <b>{player.runs}</b>
                          <span>{player.balls}</span>
                          <span>{player.fours}</span>
                          <span>{player.sixes}</span>
                          <span>
                            {player.balls ? ((player.runs / player.balls) * 100).toFixed(1) : '—'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="scorecard-extras">
                    <span>
                      EXTRAS <b>{firstInnings.extras}</b>
                    </span>
                    <span>
                      INNINGS TOTAL{' '}
                      <b>
                        {firstInnings.total}/{firstInnings.wickets}
                      </b>
                    </span>
                  </div>
                  <div className="scorecard-section-label">INDIA BOWLING</div>
                  <div className="scorecard-scroll">
                    <div className="table scorecard-bowling-table">
                      <div className="table-head">
                        <span>BOWLER</span>
                        <span>O</span>
                        <span>M</span>
                        <span>R</span>
                        <span>W</span>
                        <span>ECON</span>
                      </div>
                      {firstInnings.bowling.map((player) => (
                        <div className="table-row" key={player.name}>
                          <b>{player.name}</b>
                          <span>{player.overs}</span>
                          <span>{player.maidens}</span>
                          <span>{player.runs}</span>
                          <b>{player.wickets}</b>
                          <span>{(player.runs / Number(player.overs)).toFixed(1)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </section>

                <section className="panel">
                  <div className="panel-title scorecard-innings-title">
                    <div>
                      <h2>2nd innings · India</h2>
                      <p>
                        {match?.total || 0}/{match?.wickets || 0} ({oversText} ov) · Target{' '}
                        {match?.target || firstInnings.total + 1}
                      </p>
                    </div>
                    <span className="prediction-tag">
                      {match?.status === 'COMPLETE' ? 'INNINGS COMPLETE' : 'CHASE IN PROGRESS'}
                    </span>
                  </div>
                  <div className="scorecard-scroll">
                    <div className="table scorecard-batting-table">
                      <div className="table-head">
                        <span>BATTER</span>
                        <span>STATUS</span>
                        <span>R</span>
                        <span>B</span>
                        <span>4s</span>
                        <span>6s</span>
                        <span>SR</span>
                      </div>
                      {indiaBattingRows.map((player) => (
                        <div className="table-row" key={player.name}>
                          <b>{player.name}</b>
                          <span>{player.howOut}</span>
                          <b>{player.runs}</b>
                          <span>{player.balls}</span>
                          <span>{player.fours}</span>
                          <span>{player.sixes}</span>
                          <span>{player.strikeRate}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="scorecard-extras">
                    <span>
                      EXTRAS <b>{balls.reduce((total, ball) => total + ball.extras, 0)}</b>
                    </span>
                    <span>
                      FALL OF WICKETS <b>{fallOfWickets.join(' · ') || '—'}</b>
                    </span>
                  </div>
                  <div className="scorecard-section-label">AUSTRALIA BOWLING</div>
                  <div className="scorecard-scroll">
                    <div className="table scorecard-bowling-table">
                      <div className="table-head">
                        <span>BOWLER</span>
                        <span>O</span>
                        <span>M</span>
                        <span>R</span>
                        <span>W</span>
                        <span>ECON</span>
                      </div>
                      {australiaBowlingRows.map((player) => (
                        <div className="table-row" key={player.name}>
                          <b>{player.name}</b>
                          <span>{player.overs}</span>
                          <span>0</span>
                          <span>{player.runs}</span>
                          <b>{player.wickets}</b>
                          <span>{player.economy}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </section>
              </div>
            )}
            {tab === 'Predictions' && (
              <section className="panel prediction-panel">
                <div className="panel-title">
                  <div>
                    <h2>Call the next over</h2>
                    <p>Read the game. Trust your gut. Pick your range.</p>
                  </div>
                  <span className="prediction-tag">
                    <Sparkles size={13} /> FAN PREDICTIONS
                  </span>
                </div>
                <div className="predict-question">
                  How many runs will India score in over <b>{nextOver}</b>?
                </div>
                <div className="predict-options">
                  {['0-5', '6-10', '11+'].map((x, i) => (
                    <button
                      className={choice === x ? 'chosen' : ''}
                      disabled={locked || predictionClosed}
                      onClick={() => setChoice(x)}
                      key={x}
                    >
                      <span>{['A', 'B', 'C'][i]}</span>
                      <b>{x}</b>
                      <small>{['A quiet over', 'Steady momentum', 'Big over incoming'][i]}</small>
                      {choice === x && <i>✓</i>}
                    </button>
                  ))}
                </div>
                <div className="prediction-footer">
                  <span>
                    <Clock3 size={15} /> Closes after the first ball of the over
                  </span>
                  <button
                    className="primary-btn"
                    disabled={!choice || locked || predictionClosed || submittingPrediction}
                    onClick={predict}
                  >
                    {locked
                      ? 'Prediction locked'
                      : predictionClosed
                        ? match?.status === 'COMPLETE'
                          ? 'Match complete'
                          : 'This over is underway'
                        : 'Lock in prediction'}{' '}
                    <ChevronRight size={15} />
                  </button>
                </div>
              </section>
            )}
            {tab === 'Leaderboard' && (
              <section className="panel">
                <div className="panel-title">
                  <div>
                    <h2>Fan leaderboard</h2>
                    <p>Make the call. Climb the ranks.</p>
                  </div>
                  <span className="prediction-tag">
                    <Trophy size={13} /> THIS MATCH
                  </span>
                </div>
                <div className="leader-head">
                  <span>RANK</span>
                  <span>FAN</span>
                  <span>POINTS</span>
                  <span>PICKS</span>
                </div>
                {leaderboard.length ? (
                  leaderboard.map((u, i) => (
                    <div className="leader-row" key={u.id}>
                      <b className={i < 3 ? 'rank top-rank' : ''}>
                        {String(i + 1).padStart(2, '0')}
                      </b>
                      <span className="leader-name">
                        <i>{u.name[0]}</i>
                        {u.name}
                      </span>
                      <b>{u.points}</b>
                      <span>{u.predictions}</span>
                    </div>
                  ))
                ) : (
                  <div className="empty">
                    The leaderboard is ready. Make a prediction to claim the first spot.
                  </div>
                )}
              </section>
            )}
            {tab === 'Fan chat' && (
              <section className="panel chat-panel">
                <div className="panel-title">
                  <div>
                    <h2>Fan stand</h2>
                    <p>Good cricket. Better company.</p>
                  </div>
                  <span className="updated">
                    <span /> {chat.length} FANS CHATTING
                  </span>
                </div>
                <div className="messages">
                  {chat.map((m, i) => (
                    <div className="message-row" key={m.id || i}>
                      <i>{m.name?.[0] || 'F'}</i>
                      <div>
                        <b>
                          {m.name || 'Fan'}{' '}
                          <small>
                            {new Date(m.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </small>
                        </b>
                        <p>{m.text}</p>
                      </div>
                    </div>
                  ))}
                  <div ref={chatEnd} />
                  {!chat.length && (
                    <div className="empty">
                      Kick off the conversation. Your fellow fans are here.
                    </div>
                  )}
                </div>
                <form className="chat-form" onSubmit={sendChat}>
                  <input
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder={
                      token ? 'Share your take with the stand…' : 'Sign in to join the conversation'
                    }
                    maxLength={400}
                  />
                  <button type="submit">
                    <Send size={15} />
                  </button>
                </form>
              </section>
            )}
            {tab === 'Ask AI' && (
              <section className="panel ask-panel">
                <div className="ai-orb">
                  <Sparkles size={19} />
                </div>
                <div className="ask-intro">
                  <h2>Ask the match.</h2>
                  <p>
                    Cricket stats, context and the story behind the score. Grounded in what's
                    happening out there.
                  </p>
                </div>
                <div className="suggestions">
                  {[
                    'Who is the top scorer?',
                    'What is the current run rate?',
                    'How many runs are needed to win?',
                    'How many sixes have been hit?',
                  ].map((x) => (
                    <button key={x} onClick={() => ask(x)}>
                      {x}
                      <ChevronRight size={13} />
                    </button>
                  ))}
                </div>
                <div className="answer-box">
                  {answer || 'What would you like to know about this game?'}
                  <span>
                    <Sparkles size={12} /> KRIKBUZZ MATCH AI
                  </span>
                </div>
                <form
                  className="ask-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    ask();
                  }}
                >
                  <input
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    placeholder="Ask anything about this match…"
                  />
                  <button>
                    <Send size={15} />
                  </button>
                </form>
              </section>
            )}
            {tab === 'Admin' && user?.role === 'admin' && (
              <section className="panel admin-panel">
                <div className="panel-title">
                  <div>
                    <h2>Match operations</h2>
                    <p>Simulator and connection health · refreshes every five seconds</p>
                  </div>
                  <span className="updated">
                    <span /> ADMIN ONLY
                  </span>
                </div>
                <div className="admin-metrics">
                  <div>
                    <span>SIMULATOR</span>
                    <b className={adminStats?.running ? 'admin-running' : ''}>
                      {adminStats?.running ? 'Running' : 'Paused'}
                    </b>
                  </div>
                  <div>
                    <span>DELIVERIES</span>
                    <b>{adminStats?.ballsGenerated ?? 0}</b>
                  </div>
                  <div>
                    <span>WEBSOCKET CLIENTS</span>
                    <b>{adminStats?.connections ?? 0}</b>
                  </div>
                  <div>
                    <span>REGISTERED USERS</span>
                    <b>{adminStats?.users ?? 0}</b>
                  </div>
                  <div>
                    <span>AI PROVIDER</span>
                    <b>{adminStats?.aiProvider ?? 'Loading'}</b>
                  </div>
                  <div>
                    <span>MODERATION</span>
                    <b>{adminStats?.moderation ?? 'Loading'}</b>
                  </div>
                </div>
                <div className="admin-controls">
                  <button onClick={() => adminAction('start')}>
                    <Play size={14} /> Start
                  </button>
                  <button onClick={() => adminAction('pause')}>
                    <Pause size={14} /> Pause
                  </button>
                  <button onClick={() => adminAction('resume')}>
                    <Play size={14} /> Resume
                  </button>
                  <button onClick={() => adminAction('step')}>
                    <SkipForward size={14} /> Generate delivery
                  </button>
                  {match?.status === 'COMPLETE' && (
                    <button onClick={() => adminAction('restart')}>
                      <RefreshCw size={14} /> Restart match
                    </button>
                  )}
                </div>
              </section>
            )}
          </div>
          <aside className="right-col">
            <section className="panel mini-panel">
              <div className="side-panel-title">
                <div>
                  <h3>{match?.status === 'COMPLETE' ? 'Final score' : 'Live now'}</h3>
                  <span>
                    <i /> BALL {balls.at(-1)?.seq || 0} ·{' '}
                    {balls.at(-1) ? `${balls.at(-1)?.over}.${balls.at(-1)?.ball}` : oversText} OVERS
                  </span>
                </div>
                <MoreHorizontal size={17} aria-hidden="true" />
              </div>
              <div className="live-feed-score">
                <b>
                  IND{' '}
                  <strong>
                    {match?.total || 0}/{match?.wickets || 0}
                  </strong>
                </b>
                <span>
                  NEED {Math.max(0, (match?.target || 188) - (match?.total || 0))} OFF{' '}
                  {Math.max(0, 120 - (match?.legal || 0))}
                </span>
              </div>
              <div className="feed-stream">
                {latest.slice(0, 4).map((b, i) => (
                  <div className="feed-item" key={b.seq}>
                    <span className={`feed-ball ${b.kind.toLowerCase()}`}>
                      {b.kind === 'WICKET' ? 'W' : b.runs + b.extras}
                    </span>
                    <div>
                      <b>
                        {b.kind === 'SIX'
                          ? 'That one had wings!'
                          : b.kind === 'FOUR'
                            ? 'Timed to perfection'
                            : b.kind === 'WICKET'
                              ? 'A huge breakthrough'
                              : b.runs
                                ? 'Nudged into the gaps'
                                : 'Dot ball pressure.'}
                      </b>
                      <small>{b.commentary}</small>
                    </div>
                    <time>{i ? `${i * 2}m ago` : 'NOW'}</time>
                  </div>
                ))}
                {!latest.length && (
                  <div className="empty compact">First ball is just around the corner.</div>
                )}
              </div>
              <button className="all-commentary" onClick={() => setTab('Commentary')}>
                ALL COMMENTARY <ChevronRight size={13} />
              </button>
            </section>
            <section className="panel mini-panel poll-panel">
              <div className="side-panel-title">
                <div>
                  <h3>Quick prediction</h3>
                  <span>OVER {currentOver + 1} · YOUR CALL</span>
                </div>
                <Sparkles size={15} />
              </div>
              <p>Runs in the next over?</p>
              <div className="poll-buttons">
                {['0–5', '6–10', '11+'].map((x, i) => (
                  <button
                    key={x}
                    onClick={() => {
                      setTab('Predictions');
                      setChoice(['0-5', '6-10', '11+'][i]);
                    }}
                  >
                    {x}
                  </button>
                ))}
              </div>
              <div className="poll-caption">
                <Users size={13} /> Join {Math.max(42, chat.length * 7)} fans predicting
              </div>
            </section>
            <section className="panel mini-panel upcoming">
              <div className="side-panel-title">
                <div>
                  <h3>Coming up</h3>
                  <span>MORE FROM THE TOUR</span>
                </div>
                <MoreHorizontal size={17} aria-hidden="true" />
              </div>
              <div className="upcoming-match">
                <div className="upcoming-logos">
                  <i>IND</i>
                  <i>AUS</i>
                </div>
                <div>
                  <b>India vs Australia</b>
                  <span>3rd T20I · Sydney Cricket Ground</span>
                </div>
                <time>
                  DEC 28 <small>1:30 PM</small>
                </time>
              </div>
              <button
                className="all-commentary"
                onClick={() => setNotice('Only the current demo fixture is available.')}
              >
                FULL FIXTURES <ChevronRight size={13} />
              </button>
            </section>
            <div className="sponsor">
              <div>
                <span>POWERED BY</span>
                <b>
                  boundary<span>⚡</span>
                </b>
              </div>
              <small>Every match. Every moment.</small>
            </div>
          </aside>
        </div>
        <footer className="footer">
          <span>© 2026 KRIKBUZZ LIVE</span>
          <span>
            MADE FOR THE LOVE OF THE GAME <span className="heart">♥</span>
          </span>
          <span>
            <i /> ALL SYSTEMS OPERATIONAL
          </span>
        </footer>
      </main>
      {notice && (
        <div className="toast" onClick={() => setNotice('')}>
          {notice}
          <button>×</button>
        </div>
      )}
      {authOpen && (
        <div className="modal-backdrop" onClick={() => setAuthOpen(false)}>
          <form className="auth-modal" onClick={(e) => e.stopPropagation()} onSubmit={auth}>
            <button type="button" className="modal-close" onClick={() => setAuthOpen(false)}>
              ×
            </button>
            <div className="brand-mark">
              k<span>•</span>
            </div>
            <h2>{authMode === 'login' ? 'Welcome back' : 'Join the stand'}</h2>
            <p>Sign in to predict, chat and climb the leaderboard.</p>
            {authMode === 'signup' && <input name="name" placeholder="Your name" required />}
            <input name="email" type="email" placeholder="Email address" required />
            <input
              name="password"
              type="password"
              placeholder="Password (8+ characters)"
              minLength={8}
              required
            />
            <button className="primary-btn">
              {authMode === 'login' ? 'Sign in' : 'Create account'} <ChevronRight size={15} />
            </button>
            <button
              type="button"
              className="switch-auth"
              onClick={() => setAuthMode(authMode === 'login' ? 'signup' : 'login')}
            >
              {authMode === 'login'
                ? 'New to the stand? Create an account'
                : 'Already have an account? Sign in'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
function clientsText() {
  return 'LIVE FANS';
}
