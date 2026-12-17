import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RomanticAudio } from "./audio";

type MiniGameProps = {
  audio: RomanticAudio | null;
  onComplete: () => void;
};

export function Glyph({ name, size = 24 }: { name: "heart" | "star" | "moon" | "snow" | "sparkle"; size?: number }) {
  const common = { width: size, height: size, viewBox: "0 0 32 32", fill: "none", "aria-hidden": true as const };
  if (name === "heart") return <svg {...common}><path d="M16 27 5.4 16.7C-1 10.3 8.6 1.7 16 9.1c7.4-7.4 17 1.2 10.6 7.6L16 27Z" fill="currentColor" /></svg>;
  if (name === "star") return <svg {...common}><path d="m16 3.2 3.9 8 8.8 1.3-6.4 6.2 1.5 8.8-7.8-4.2-7.9 4.2 1.5-8.8-6.4-6.2 8.8-1.3 4-8Z" fill="currentColor" /></svg>;
  if (name === "moon") return <svg {...common}><path d="M24.7 21.5A13 13 0 0 1 10.5 7.3 12 12 0 1 0 24.7 21.5Z" fill="currentColor" /><circle cx="22.8" cy="8.5" r="1.2" fill="currentColor" /><circle cx="27" cy="13" r=".8" fill="currentColor" /></svg>;
  if (name === "snow") return <svg {...common} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M16 3v26M4.7 9.5l22.6 13M4.7 22.5l22.6-13M12.3 6.4 16 10l3.7-3.6M12.3 25.6 16 22l3.7 3.6M6.8 13.2l5 .1-.1-5M25.2 18.8l-5-.1.1 5M6.8 18.8l5-.1-.1 5M25.2 13.2l-5 .1.1-5" /></svg>;
  return <svg {...common} fill="currentColor"><path d="m16 1.8 2.25 9.8L28 8l-3.6 9.2L31 21l-9.7-.6L22 31l-6-8.2L10 31l.7-10.6L1 21l6.6-3.8L4 8l9.75 3.6L16 1.8Z" /></svg>;
}

/**
 * A button that reacts instantly on pointerdown (zero-latency feedback on
 * touch) while the synthetic `click` that browsers fire right after the same
 * interaction — and keyboard activation (Enter/Space) — is de-duplicated.
 *
 * Why: these mini-games used to bind BOTH onPointerDown and onClick to the
 * same handler. A real tap fires both, so every tap ran twice: the star
 * puzzle advanced two steps per tap and became unsolvable, the heart/ memory
 * games processed each tap twice. `dispatch_event("pointerdown")` in the old
 * tests never produced the following click, which is why the bug slipped
 * through.
 */
function PressButton({ className, disabled, onPress, children, ...rest }: {
  className?: string;
  disabled?: boolean;
  onPress: () => void;
  children: React.ReactNode;
  "aria-label"?: string;
}) {
  const lastPointerAt = useRef(-1e9);
  return (
    <button
      type="button"
      className={className}
      disabled={disabled}
      onPointerDown={(event) => {
        if (disabled) return;
        if (event.pointerType === "mouse" && event.button !== 0) return;
        // keep the instant feedback but stop focus/scroll side effects
        event.preventDefault();
        lastPointerAt.current = performance.now();
        onPress();
      }}
      onClick={() => {
        if (disabled) return;
        // the click that belongs to the pointerdown we just handled
        if (performance.now() - lastPointerAt.current < 700) return;
        onPress();
      }}
      {...rest}
    >
      {children}
    </button>
  );
}

const heartBoard = [
  { kind: "heart", x: 1 }, { kind: "heart", x: 2 }, { kind: "snow", x: 3 }, { kind: "heart", x: 4 },
  { kind: "heart", x: 5 }, { kind: "snow", x: 6 }, { kind: "heart", x: 7 }, { kind: "heart", x: 8 },
  { kind: "heart", x: 9 }, { kind: "heart", x: 10 }, { kind: "snow", x: 11 }, { kind: "heart", x: 12 },
  { kind: "heart", x: 13 }, { kind: "heart", x: 14 }, { kind: "heart", x: 15 }, { kind: "snow", x: 16 },
] as const;

export function HeartCollector({ audio, onComplete }: MiniGameProps) {
  const [score, setScore] = useState(0);
  const [seconds, setSeconds] = useState(32);
  const [caught, setCaught] = useState<number[]>([]);
  const [mistakes, setMistakes] = useState(0);
  const [won, setWon] = useState(false);
  const [lost, setLost] = useState(false);
  const didComplete = useRef(false);
  const pickedRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    if (won || lost) return;
    const timer = window.setInterval(() => setSeconds((value) => {
      if (value <= 1) {
        window.clearInterval(timer);
        setLost(true);
        return 0;
      }
      return value - 1;
    }), 1000);
    return () => window.clearInterval(timer);
  }, [won, lost]);

  useEffect(() => {
    if (score >= 12 && !didComplete.current) {
      didComplete.current = true;
      setWon(true);
      audio?.success();
    }
  }, [score, audio]);

  const pick = (index: number, kind: "heart" | "snow") => {
    if (pickedRef.current.has(index) || won || lost) return;
    pickedRef.current.add(index);
    setCaught((list) => [...list, index]);
    if (kind === "heart") {
      setScore((value) => value + 1);
      audio?.collect();
    } else {
      setMistakes((value) => value + 1);
      setScore((value) => Math.max(0, value - 1));
      setSeconds((value) => Math.max(0, value - 2));
      audio?.wrong();
    }
  };

  const retry = () => {
    setScore(0);
    setSeconds(32);
    setCaught([]);
    setMistakes(0);
    setLost(false);
    setWon(false);
    didComplete.current = false;
    pickedRef.current = new Set();
  };

  return (
    <div className="minigame-body">
      <div className="collector-status">
        <div className="collector-meter" aria-label={`جمعت ${score} من 12 قلباً`}>
          <span className="meter-heart"><Glyph name="heart" size={15} /></span>
          <b>{score}<i>/12</i></b>
          <span className="meter-track"><span style={{ width: `${Math.min(100, (score / 12) * 100)}%` }} /></span>
        </div>
        <div className={`time-chip ${seconds <= 8 ? "urgent" : ""}`}><span className="time-dot" />{`00:${String(seconds).padStart(2, "0")}`}</div>
      </div>
      <div className="collector-copy">
        <span className="eyebrow">تحدّي جمع القلوب</span>
        <p>المسي القلوب الوردية قبل انتهاء الوقت، وابتعدي عن رقاقات الثلج.</p>
      </div>
      <div className="heart-board" role="group" aria-label="لوحة جمع القلوب">
        {heartBoard.map((cell) => {
          const active = !caught.includes(cell.x);
          return (
            <PressButton
              key={cell.x}
              className={`board-token ${cell.kind === "heart" ? "token-heart" : "token-snow"} ${active ? "" : "token-caught"}`}
              onPress={() => pick(cell.x, cell.kind)}
              disabled={!active || won || lost}
              aria-label={cell.kind === "heart" ? "قلب لامع" : "رقاقة ثلج"}
            >
              <span className="token-orbit" />
              <Glyph name={cell.kind} size={23} />
            </PressButton>
          );
        })}
      </div>
      <div className="game-footnote"><span className="footnote-star"><Glyph name="sparkle" size={14} /></span> كل قلب يقرّبجِ خطوة من المفاجأة.</div>
      {mistakes > 0 && !won && <div className="tiny-warning">رقاقة الثلج جمّدت ثانية من الوقت… انتبهي!</div>}
      {(won || lost) && (
        <div className="game-result-scrim">
          <div className={`game-result-card ${won ? "won" : "lost"}`}>
            <div className="result-seal"><Glyph name={won ? "heart" : "snow"} size={29} /></div>
            <span className="eyebrow">{won ? "أحسنتِ يا فوشه" : "ما زال أمامجِ وقت"}</span>
            <h3>{won ? "امتلأت المدينة حبّاً" : "لنجرّب مرة ثانية"}</h3>
            <p>{won ? "جمعتِ كل القلوب المطلوبة، والنجوم تضيء طريقجِ الآن." : "كل محاولة تقرّبجِ أكثر. أعيدي التحدّي بهدوء."}</p>
            {won ? <button className="primary-button compact" onClick={onComplete}>تابعي الرحلة <span>←</span></button> : <button className="primary-button compact" onClick={retry}>أعيدي المحاولة <span>↻</span></button>}
          </div>
        </div>
      )}
    </div>
  );
}

const sequence = [1, 3, 0];

export function StarPuzzle({ audio, onComplete }: MiniGameProps) {
  const [mode, setMode] = useState<"show" | "play" | "done">("show");
  const [lit, setLit] = useState<number | null>(null);
  const [step, setStep] = useState(0);
  const [mistake, setMistake] = useState(false);
  const [round, setRound] = useState(0);
  const [showPressed, setShowPressed] = useState<number | null>(null);
  const timers = useRef<number[]>([]);
  const flashTimer = useRef<number | null>(null);
  const settled = useRef(false);

  // Mirror of the phase/step so a tap is always evaluated against the LATEST
  // values (a tap on the final beat of the demo lands in the same tick as the
  // "play" phase switch and would otherwise be judged against stale state).
  const modeRef = useRef<"show" | "play" | "done">("show");
  const stepRef = useRef(0);
  const pendingRef = useRef<number | null>(null);

  const clearTimers = () => {
    timers.current.forEach(window.clearTimeout);
    timers.current = [];
  };
  const later = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  };
  // visual "tap registered" flash — independent of the demo/retry timers
  const flash = (index: number) => {
    if (flashTimer.current !== null) window.clearTimeout(flashTimer.current);
    setShowPressed(index);
    flashTimer.current = window.setTimeout(() => setShowPressed(null), 170);
  };

  const presentSequence = () => {
    clearTimers();
    modeRef.current = "show";
    stepRef.current = 0;
    // note: pendingRef is intentionally NOT cleared here — a tap made while the
    // sequence was being replayed (or during the short mistake pause) is still
    // honoured as soon as the board becomes playable again.
    setMode("show");
    setStep(0);
    setMistake(false);
    setLit(null);
    const start = 300;
    const gap = 590;
    const litFor = 420;
    sequence.forEach((star, index) => {
      later(() => {
        setLit(star);
        audio?.tap();
      }, start + index * gap);
      later(() => setLit(null), start + litFor + index * gap);
    });
    const playAt = start + sequence.length * gap + 90;
    later(() => {
      setLit(null);
      modeRef.current = "play";
      setMode("play");
      // if she tapped during the demo, honour it now instead of dropping it
      const pending = pendingRef.current;
      pendingRef.current = null;
      if (pending !== null) {
        later(() => select(pending), 10);
      }
    }, playAt);
  };

  useEffect(() => () => {
    if (flashTimer.current !== null) window.clearTimeout(flashTimer.current);
  }, []);

  useEffect(() => {
    presentSequence();
    return clearTimers;
    // Start once; retry is triggered explicitly below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const retry = useCallback(() => {
    settled.current = false;
    setRound((value) => value + 1);
    presentSequence();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const select = (index: number) => {
    const currentMode = modeRef.current;
    if (currentMode === "done") return;
    if (currentMode === "show") {
      // remember the tap and replay it when the demo ends
      pendingRef.current = index;
      flash(index);
      return;
    }
    const expected = sequence[stepRef.current];
    if (expected === index) {
      audio?.tap();
      stepRef.current += 1;
      setStep(stepRef.current);
      flash(index);
      if (stepRef.current >= sequence.length && !settled.current) {
        settled.current = true;
        modeRef.current = "done";
        setMode("done");
        audio?.success();
      }
    } else {
      audio?.wrong();
      setMistake(true);
      flash(index);
      stepRef.current = 0;
      setStep(0);
      modeRef.current = "show"; // freeze input during the error pause
      setMode("show"); // and say so, so the board never looks playable while frozen
      clearTimers();
      later(retry, 560);
    }
  };

  const heading = mode === "show"
    ? "راقبي ترتيب اللمعات…"
    : mode === "done"
      ? "وجدتِ الطريق الصحيح."
      : `اختاري النجمة التالية · ${Math.min(step + 1, sequence.length)} من ${sequence.length}`;

  return (
    <div className="minigame-body puzzle-body">
      <div className="puzzle-heading"><span className="eyebrow">لغز النجوم · المحاولة {round + 1}</span><p>{heading}</p></div>
      <div className={`star-puzzle-board ${mode === "show" ? "watching" : ""} ${mode === "done" ? "solved" : ""}`}>
        {[0, 1, 2, 3].map((index) => (
          <PressButton
            key={index}
            className={`puzzle-star ${lit === index ? "is-lit" : ""} ${showPressed === index ? "is-tapped" : ""} ${mode === "done" ? "is-lit" : ""}`}
            onPress={() => select(index)}
            aria-label={`النجمة ${index + 1}`}
          >
            <span className="puzzle-star-ring" /><Glyph name="star" size={31} />
          </PressButton>
        ))}
        <div className="puzzle-center"><span><Glyph name="heart" size={19} /></span></div>
      </div>
      <div className={`puzzle-feedback ${mistake ? "show" : ""}`}>{mistake ? "مو هذا الترتيب… شاهدي اللمعات مرة ثانية." : ""}</div>
      <div className="sequence-dots" aria-label={`التقدم ${step} من 3`}>{sequence.map((_, i) => <span key={i} className={i < step ? "complete" : ""} />)}</div>
      {mode === "done" && <div className="puzzle-success"><span>انفتح قلب المدينة</span><button className="primary-button compact" onClick={onComplete}>تابعي <span>←</span></button></div>}
    </div>
  );
}

type PairCard = { id: number; face: "heart" | "star" | "moon"; key: number };

export function MemoryGame({ audio, onComplete }: MiniGameProps) {
  const cards = useMemo<PairCard[]>(() => {
    const items: PairCard[] = ["heart", "star", "moon"].flatMap((face, pair) => [
      { id: pair * 2, face: face as PairCard["face"], key: pair },
      { id: pair * 2 + 1, face: face as PairCard["face"], key: pair },
    ]);
    return items.sort(() => Math.random() - 0.5);
  }, []);
  const [selected, setSelected] = useState<number[]>([]);
  const [matched, setMatched] = useState<number[]>([]);
  const [moves, setMoves] = useState(0);
  const [complete, setComplete] = useState(false);
  const blockedRef = useRef(false);
  const flipTimers = useRef<number[]>([]);
  useEffect(() => () => { flipTimers.current.forEach(window.clearTimeout); flipTimers.current = []; }, []);

  const pick = (index: number) => {
    if (blockedRef.current || selected.includes(index) || matched.includes(index) || complete) return;
    audio?.tap();
    if (selected.length === 0) {
      setSelected([index]);
      return;
    }
    const first = selected[0];
    setSelected([first, index]);
    setMoves((value) => value + 1);
    blockedRef.current = true;
    if (cards[first].key === cards[index].key) {
      flipTimers.current.push(window.setTimeout(() => {
        setMatched((items) => [...items, first, index]);
        setSelected([]);
        blockedRef.current = false;
        audio?.success();
      }, 250));
    } else {
      flipTimers.current.push(window.setTimeout(() => {
        setSelected([]);
        blockedRef.current = false;
      }, 620));
    }
  };

  useEffect(() => {
    if (matched.length === cards.length && !complete) {
      setComplete(true);
      audio?.success();
    }
  }, [matched, cards.length, complete, audio]);

  return (
    <div className="minigame-body memory-body">
      <div className="memory-intro"><span className="eyebrow">ذاكرة المحبة</span><p>اقلبي البطاقات، واجمعي كل زوج متشابه.</p></div>
      <div className="memory-count"><span><Glyph name="sparkle" size={14} /></span>{`${matched.length / 2} من 3 أزواج`}<i>·</i>{` ${moves} محاولة`}</div>
      <div className="memory-grid" role="group" aria-label="بطاقات الذاكرة">
        {cards.map((card, index) => {
          const revealed = selected.includes(index) || matched.includes(index);
          return (
            <PressButton
              key={card.id}
              className={`memory-card ${revealed ? "revealed" : ""} ${matched.includes(index) ? "matched" : ""}`}
              onPress={() => pick(index)}
              aria-label={revealed ? "بطاقة مكشوفة" : "بطاقة مخفية"}
            >
              <span className="memory-card-back"><Glyph name="sparkle" size={21} /></span>
              <span className="memory-card-front"><Glyph name={card.face} size={31} /></span>
            </PressButton>
          );
        })}
      </div>
      <div className="memory-note">كل ذكرى جميلة تلاقي مكانها بقلبجِ.</div>
      {complete && <div className="memory-complete"><div className="result-seal"><Glyph name="heart" size={28} /></div><h3>كل الذكريات لقت بعضها</h3><p>الآن صار قلب المدينة مستعداً لسرّ النجوم.</p><button className="primary-button compact" onClick={onComplete}>تابعي الحكاية <span>←</span></button></div>}
    </div>
  );
}
