import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import CityScene, { type MoveInput, type WorldItem } from "./CityScene";
import { HeartCollector, Glyph, MemoryGame, StarPuzzle } from "./MiniGames";
import { RomanticAudio } from "./audio";

type Phase = "locked" | "unlocking" | "story" | "game" | "cinematic" | "final";
type Modal = "invitation" | "heart" | "wishMessage" | "memory" | "puzzle" | "wishChoice" | "pause" | "final" | null;

type IconName = "lock" | "music" | "musicOff" | "sound" | "soundOff" | "pause" | "play" | "arrow" | "close" | "run" | "up" | "down" | "left" | "right" | "letter" | "compass" | "restart" | "volume" | "check" | "sparkle" | "door";

const STAR_ITEMS: WorldItem[] = [
  { id: "star-lantern", type: "star", x: -4.15, z: 1.05 },
  { id: "star-bridge", type: "star", x: 4.2, z: -0.75 },
  { id: "star-clock", type: "star", x: -0.4, z: -4.05 },
];
const WISH_ITEMS: WorldItem[] = [
  { id: "wish-moon", type: "wish", x: -4.35, z: -2.65 },
  { id: "wish-fountain", type: "wish", x: 4.3, z: -3.2 },
];

const discoveredMessages: Record<string, string> = {
  "wish-moon": "يمكن ما أكون يمجِ هسه، بس صدگيني كل خطوة تخطينها بهالمدينة، أكو حب ينتظرجِ بنهايتها. ❤️",
  "wish-fountain": "بعض الصدف تصير أجمل من كل الأحلام، وانتي أجمل صدفة صارت بحياتي.",
};

const wishOptions = [
  { id: "wish-star", message: "أتمنى تكون سنتج الجديدة مليانة فرح، لأن ابتسامتج تستاهل كل الأشياء الحلوة." },
  { id: "wish-moonlight", message: "إذا كانت النجوم تگدر تحچي، جان كل نجمة حچت لجِ شكد انتي غالية." },
  { id: "wish-lantern", message: "كل ضو بهالمدينة خبّيته حتى يذكّرني بضحكتج، ويخلي ليلتج أدفى." },
];

const finaleMessage = `وأخيراً وصلتي يا فوشه... ❤️

يمكن هاي مجرد لعبة صغيرة، بس كل تفصيلة بيها انعملت حتى أرسم لجِ ابتسامة.

همام يتمنى لجِ سنة جديدة تشبه قلبجِ... حلوة، دافئة، ومليانة فرح.

أتمنى كل أحلامجِ تصير حقيقة، وكل أيامِج تكون أجمل من اللي قبلها.

وإذا أكو أمنية وحدة أتمنى تتحقق بهالسنة، فهي أشوفجِ دائماً سعيدة ومبتسمة.

كل عام وانتي أجمل تفاصيل أيامي، وكل عام وانتي بخير يا فوشه.

من همام، بكل الحب. ❤️`;

function Icon({ name, size = 19 }: { name: IconName; size?: number }) {
  const common = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const };
  switch (name) {
    case "lock": return <svg {...common}><rect x="4" y="10" width="16" height="11" rx="3" /><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" /></svg>;
    case "music": return <svg {...common}><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></svg>;
    case "musicOff": return <svg {...common}><path d="M9 17V5l12-2v11M6 17.2V9M3 3l18 18" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></svg>;
    case "sound": return <svg {...common}><path d="M4 10v4h4l5 4V6l-5 4H4Z" /><path d="M17 9a5 5 0 0 1 0 6M19.5 6.5a8.5 8.5 0 0 1 0 11" /></svg>;
    case "soundOff": return <svg {...common}><path d="M4 10v4h4l5 4V6l-5 4H4ZM17 9l5 6m0-6-5 6" /></svg>;
    case "pause": return <svg {...common}><path d="M8 5v14M16 5v14" strokeWidth="2.5" /></svg>;
    case "play": return <svg {...common}><path d="m8 5 11 7-11 7V5Z" fill="currentColor" stroke="none" /></svg>;
    case "arrow": return <svg {...common}><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
    case "close": return <svg {...common}><path d="m6 6 12 12M18 6 6 18" /></svg>;
    case "run": return <svg {...common}><circle cx="15" cy="4.5" r="2" /><path d="m13 8-3 4 4 2 2 5m-6-7-4 2-2 4m8-4 4-3 3 1m-9 2-3 6" /></svg>;
    case "up": return <svg {...common}><path d="m5 14 7-7 7 7" /></svg>;
    case "down": return <svg {...common}><path d="m5 10 7 7 7-7" /></svg>;
    case "left": return <svg {...common}><path d="m14 5-7 7 7 7" /></svg>;
    case "right": return <svg {...common}><path d="m10 5 7 7-7 7" /></svg>;
    case "letter": return <svg {...common}><path d="M4 6.5A2.5 2.5 0 0 1 6.5 4H20v15H6.5A2.5 2.5 0 0 0 4 21V6.5Z" /><path d="M4 7h12M8 10h8M8 13h6" /></svg>;
    case "compass": return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="m15.7 8.3-2.4 5-5 2.4 2.4-5 5-2.4Z" fill="currentColor" fillOpacity=".24" /></svg>;
    case "restart": return <svg {...common}><path d="M4.8 8A8 8 0 1 1 4 13" /><path d="M4 4v4h4M12 8v4l3 2" /></svg>;
    case "volume": return <svg {...common}><path d="M4 10v4h4l5 4V6l-5 4H4Z" /><path d="M17 9a5 5 0 0 1 0 6" /></svg>;
    case "check": return <svg {...common}><path d="m5 12 4.5 4.5L19 7" /></svg>;
    case "door": return <svg {...common}><path d="M4 21h16M7 21V4.5L17 3v18M11 12h.01" /><path d="M5 7h2" /></svg>;
    default: return <Glyph name="sparkle" size={size} />;
  }
}

function numberAr(value: number) {
  return new Intl.NumberFormat("ar-IQ").format(value);
}

function modalLabel(modal: Modal) {
  switch (modal) {
    case "invitation": return "الدعوة الغامضة";
    case "heart": return "تحدّي جمع القلوب";
    case "wishMessage": return "رسالة من همام";
    case "memory": return "ذاكرة المحبة";
    case "puzzle": return "لغز النجوم";
    case "wishChoice": return "أمنية سحرية";
    case "pause": return "استراحة قصيرة";
    case "final": return "رسالة من همام";
    default: return "حكاية رأس السنة";
  }
}

function ModalFrame({ children, className = "", onClose, label }: { children: React.ReactNode; className?: string; onClose?: () => void; label: string }) {
  return (
    <div className="modal-backdrop" role="presentation">
      <section className={`modal-card ${className}`} role="dialog" aria-modal="true" aria-label={label}>
        {onClose && <button className="modal-close" onClick={onClose} aria-label="إغلاق"><Icon name="close" size={17} /></button>}
        <div className="modal-topline"><span className="modal-knot"><Glyph name="sparkle" size={14} /></span><span>{label}</span><span className="modal-line" /></div>
        {children}
      </section>
    </div>
  );
}

type DirectionKey = "up" | "down" | "left" | "right";

function ControlPad({ inputRef, interact, canInteract, runToggle, onJump }: {
  inputRef: React.MutableRefObject<MoveInput>;
  interact: () => void;
  canInteract: boolean;
  runToggle: () => void;
  onJump: () => void;
}) {
  // Multi-touch bookkeeping: every finger gets its own pointer id, so sliding
  // from "up" to "right" while another finger holds "run" never sticks a key.
  const activePointers = useRef(new Map<number, DirectionKey>());
  const press = (direction: DirectionKey, value: boolean) => { inputRef.current[direction] = value; };

  const releasePointer = (pointerId: number) => {
    const direction = activePointers.current.get(pointerId);
    if (direction === undefined) return;
    activePointers.current.delete(pointerId);
    // another finger may still be holding the same direction
    let stillHeld = false;
    activePointers.current.forEach((dir) => { if (dir === direction) stillHeld = true; });
    if (!stillHeld) press(direction, false);
  };

  const directionButton = (direction: DirectionKey, cls: string) => (
    <button
      type="button"
      className={`direction-button ${cls}`}
      aria-label={`تحركي ${direction === "up" ? "للأمام" : direction === "down" ? "للخلف" : direction === "left" ? "لليسار" : "لليمين"}`}
      onPointerDown={(event) => {
        event.preventDefault();
        activePointers.current.set(event.pointerId, direction);
        press(direction, true);
        try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* ignore */ }
      }}
      onPointerUp={(event) => { event.preventDefault(); releasePointer(event.pointerId); }}
      onPointerCancel={(event) => releasePointer(event.pointerId)}
      onLostPointerCapture={(event) => releasePointer(event.pointerId)}
      onContextMenu={(event) => event.preventDefault()}
    ><Icon name={direction} size={17} /></button>
  );

  return (
    <div className="controls-wrap">
      <div className="movement-pad" aria-label="لوحة الحركة">
        <span className="pad-glow" />
        {directionButton("up", "pad-up")}
        {directionButton("left", "pad-left")}
        <span className="pad-center"><span className="pad-center-dot" /></span>
        {directionButton("right", "pad-right")}
        {directionButton("down", "pad-down")}
      </div>
      <div className="action-controls">
        <button className={`round-control run-control ${inputRef.current.run ? "active" : ""}`} onClick={runToggle} aria-label="الجري"><Icon name="run" size={19} /><span>ركض</span></button>
        <button className="round-control jump-control" onClick={onJump} aria-label="قفزة"><span className="jump-symbol">↑</span><span>قفزة</span></button>
      </div>
      {canInteract && <button className="interact-button" onClick={interact}><span className="interact-icon"><Icon name="letter" size={17} /></span><span>اقرئي الرسالة</span><b>تفاعل</b></button>}
    </div>
  );
}

export default function App() {
  const [phase, setPhase] = useState<Phase>("locked");
  const [modal, setModal] = useState<Modal>(null);
  const [password, setPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [chapter, setChapter] = useState(0);
  const [foundStars, setFoundStars] = useState<string[]>([]);
  const [heartDone, setHeartDone] = useState(false);
  const [foundWishes, setFoundWishes] = useState<string[]>([]);
  const [memoryDone, setMemoryDone] = useState(false);
  const [puzzleDone, setPuzzleDone] = useState(false);
  const [wishChoice, setWishChoice] = useState<string | null>(null);
  const [lastMessage, setLastMessage] = useState("");
  const [nearbyId, setNearbyId] = useState<string | null>(null);
  const [position, setPosition] = useState({ x: 0, z: 3.45 });
  const [toast, setToast] = useState("");
  const [musicOn, setMusicOn] = useState(true);
  const [effectsOn, setEffectsOn] = useState(true);
  const [volume, setVolume] = useState(0.34);
  const [finalStage, setFinalStage] = useState(0);
  const inputRef = useRef<MoveInput>({ up: false, down: false, left: false, right: false, run: false, jump: false });
  const audioRef = useRef<RomanticAudio | null>(null);
  const toastTimer = useRef<number | null>(null);
  const unlockTimer = useRef<number | null>(null);
  const messageTimer = useRef<number[]>([]);

  if (!audioRef.current) audioRef.current = new RomanticAudio();
  const audio = audioRef.current;

  const currentItems = useMemo(() => {
    if (phase !== "game") return [];
    if (chapter === 1) return STAR_ITEMS.filter((item) => !foundStars.includes(item.id));
    if (chapter === 2) return WISH_ITEMS.filter((item) => !foundWishes.includes(item.id));
    return [];
  }, [phase, chapter, foundStars, foundWishes]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2600);
  }, []);

  const clearInput = useCallback(() => {
    inputRef.current.up = false;
    inputRef.current.down = false;
    inputRef.current.left = false;
    inputRef.current.right = false;
    inputRef.current.run = false;
    inputRef.current.jump = false;
    const button = document.querySelector(".run-control");
    if (button) button.classList.remove("active");
  }, []);

  const restart = useCallback(() => {
    if (unlockTimer.current !== null) window.clearTimeout(unlockTimer.current);
    messageTimer.current.forEach(window.clearTimeout);
    messageTimer.current = [];
    clearInput();
    setPhase("locked");
    setModal(null);
    setPassword("");
    setPasswordError("");
    setChapter(0);
    setFoundStars([]);
    setHeartDone(false);
    setFoundWishes([]);
    setMemoryDone(false);
    setPuzzleDone(false);
    setWishChoice(null);
    setLastMessage("");
    setNearbyId(null);
    setPosition({ x: 0, z: 3.45 });
    setFinalStage(0);
    setToast("");
    audio?.setCinematicQuiet(false);
    audio?.start();
    audio?.success();
  }, [audio, clearInput]);

  const unlock = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (password !== "mylove") {
      setPasswordError("ما انفتح الباب بعد… جرّبي مرة ثانية يا جميلة. ❤️");
      audio?.wrong();
      return;
    }
    setPasswordError("");
    setPassword("");
    setPhase("unlocking");
    audio?.unlock();
    unlockTimer.current = window.setTimeout(() => {
      setPhase("story");
      setModal("invitation");
    }, 620);
  };

  const enterAdventure = () => {
    setModal(null);
    setPhase("game");
    setChapter(1);
    showToast("النجوم تنتظر خطوتجِ الأولى…");
    audio?.success();
  };

  const handleCollect = useCallback((id: string) => {
    setFoundStars((previous) => {
      if (previous.includes(id)) return previous;
      const next = [...previous, id];
      return next;
    });
    audio?.collect();
    showToast("وجدتِ نجمة من نجوم المدينة! +١");
  }, [audio, showToast]);

  const interact = useCallback(() => {
    if (!nearbyId || phase !== "game" || chapter !== 2) return;
    const message = discoveredMessages[nearbyId];
    if (!message || foundWishes.includes(nearbyId)) return;
    setLastMessage(message);
    setFoundWishes((previous) => previous.includes(nearbyId) ? previous : [...previous, nearbyId]);
    setNearbyId(null);
    setModal("wishMessage");
    audio?.success();
  }, [audio, nearbyId, phase, chapter, foundWishes]);

  const onKeyDown = useCallback((event: KeyboardEvent) => {
    if (phase !== "game" || modal !== null) return;
    const key = event.key.toLowerCase();
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key)) event.preventDefault();
    if (event.repeat) return; // holding a key must not re-fire jump / interact
    if (key === "arrowup" || key === "w") inputRef.current.up = true;
    if (key === "arrowdown" || key === "s") inputRef.current.down = true;
    if (key === "arrowleft" || key === "a") inputRef.current.left = true;
    if (key === "arrowright" || key === "d") inputRef.current.right = true;
    if (key === "shift") {
      inputRef.current.run = true;
      const button = document.querySelector(".run-control");
      if (button) button.classList.add("active");
    }
    if (key === " ") inputRef.current.jump = true;
    if (key === "e" || key === "enter") interact();
  }, [phase, modal, interact]);

  const onKeyUp = useCallback((event: KeyboardEvent) => {
    const key = event.key.toLowerCase();
    if (key === "arrowup" || key === "w") inputRef.current.up = false;
    if (key === "arrowdown" || key === "s") inputRef.current.down = false;
    if (key === "arrowleft" || key === "a") inputRef.current.left = false;
    if (key === "arrowright" || key === "d") inputRef.current.right = false;
    if (key === "shift") {
      inputRef.current.run = false;
      const button = document.querySelector(".run-control");
      if (button) button.classList.remove("active");
    }
  }, []);

  useEffect(() => {
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    const clear = () => clearInput();
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", clear);
    };
  }, [onKeyDown, onKeyUp, clearInput]);

  useEffect(() => {
    if (phase !== "game" || modal !== null) clearInput();
  }, [phase, modal, clearInput]);

  useEffect(() => {
    if (phase !== "game" || modal !== null) return;
    if (chapter === 1 && foundStars.length >= 3 && !heartDone) setModal("heart");
    if (chapter === 2 && foundWishes.length >= 2 && !memoryDone) setModal("memory");
    if (chapter === 3 && !puzzleDone) setModal("puzzle");
    if (chapter === 3 && puzzleDone && !wishChoice) setModal("wishChoice");
  }, [phase, modal, chapter, foundStars.length, heartDone, foundWishes.length, memoryDone, puzzleDone, wishChoice]);

  useEffect(() => {
    if (phase !== "cinematic") return;
    clearInput();
    audio?.setCinematicQuiet(true);
    setFinalStage(1);
    const sequence: Array<[number, number]> = [[2, 1600], [3, 3200], [4, 5200], [5, 8400], [6, 11000], [7, 13200]];
    messageTimer.current = sequence.map(([stage, delay]) => window.setTimeout(() => {
      setFinalStage(stage);
      if (stage === 5) audio?.setCinematicQuiet(false);
      if (stage === 7) audio?.fireworks();
    }, delay));
    messageTimer.current.push(window.setTimeout(() => {
      setPhase("final");
      setModal("final");
    }, 16500));
    return () => {
      messageTimer.current.forEach(window.clearTimeout);
      messageTimer.current = [];
    };
  }, [phase, clearInput, audio]);

  useEffect(() => {
    if (modal !== "pause") return;
    clearInput();
  }, [modal, clearInput]);

  useEffect(() => {
    audio?.setMusic(musicOn);
  }, [audio, musicOn]);
  useEffect(() => {
    audio?.setEffects(effectsOn);
  }, [audio, effectsOn]);
  useEffect(() => {
    audio?.setVolume(volume);
  }, [audio, volume]);

  useEffect(() => () => {
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    if (unlockTimer.current !== null) window.clearTimeout(unlockTimer.current);
    messageTimer.current.forEach(window.clearTimeout);
    audio?.stop();
  }, [audio]);

  const handleHeartComplete = () => {
    setHeartDone(true);
    setModal(null);
    setChapter(2);
    showToast("جمعتِ القلوب… والرسائل القديمة بدأت تلمع.");
    audio?.success();
  };

  const handleMemoryComplete = () => {
    setMemoryDone(true);
    setModal(null);
    setChapter(3);
    showToast("تجمّعت الذكريات… تبقّى لغز واحد.");
  };

  const handlePuzzleComplete = () => {
    setPuzzleDone(true);
    setModal(null);
    audio?.success();
    showToast("انفتح قلب المدينة أمامجِ.");
  };

  const chooseWish = (id: string) => {
    setWishChoice(id);
    audio?.success();
  };

  const startFinale = () => {
    setModal(null);
    setChapter(4);
    setPhase("cinematic");
    setFinalStage(1);
    audio?.start();
    showToast("");
  };

  const positionUpdate = useCallback((next: { x: number; z: number }) => setPosition(next), []);
  const nearUpdate = useCallback((id: string | null) => setNearbyId(id), []);
  const playFootstep = useCallback(() => audio?.footstep(), [audio]);

  const currentChapter = chapter === 1
    ? { title: "شارع النجوم", eyebrow: "الفصل الثاني · اكتشاف", objective: foundStars.length < 3 ? "اجمعي النجوم الثلاثة التي تضيء الطريق." : "التقطي القلوب الوردية، وتجنّبي رقاقات الثلج." }
    : chapter === 2
      ? { title: "الأمنيات المنسية", eyebrow: "الفصل الثالث · رسائل", objective: "اعثري على الرسالتين المخبّأتين في أرجاء الساحة." }
      : { title: "قلب المدينة", eyebrow: "الفصل الرابع · لغز", objective: "اتبعي ترتيب اللمعات، ثم اختاري نجمة أمنيتجِ." };

  const starCount = foundStars.length;
  const wishCount = foundWishes.length;
  const gateOpen = phase !== "locked";
  const sceneLocked = phase === "locked";
  const cinematicCaptions: Record<number, string> = {
    1: "وحين اكتملت الخطوات… سكتت المدينة لحظة.",
    2: "ثم اشتعلت النوافذ، واحدةً بعد أخرى.",
    3: "وتساقطت القلوب مع الثلج كأن السماء تبتسم.",
    4: "هناك، عند آخر الممر… ظهر ظلّ مألوف.",
    5: "كان همام يقترب، وكل المسافة بينكما تختفي.",
    6: "وأخيراً… صار اللقاء حقيقةً بين نجمتين.",
    7: "رفعت المدينة قلباً من النجوم، واحتفلت بكما. ❤️",
  };

  const onAudioMusic = () => {
    setMusicOn((value) => !value);
    audio?.tap();
  };
  const onAudioEffects = () => {
    setEffectsOn((value) => !value);
    audio?.tap();
  };

  const runningToggle = () => {
    const next = !inputRef.current.run;
    inputRef.current.run = next;
    const button = document.querySelector(".run-control");
    if (button) button.classList.toggle("active", next);
    audio?.tap();
  };

  const handleJump = () => {
    inputRef.current.jump = true;
    audio?.tap();
  };

  return (
    <main className="game-shell" dir="rtl">
      <CityScene
        locked={sceneLocked}
        gateOpen={gateOpen}
        paused={phase !== "game" || modal !== null}
        items={currentItems}
        inputRef={inputRef}
        finalStage={phase === "cinematic" || phase === "final" ? finalStage : 0}
        onCollect={handleCollect}
        onNearChange={nearUpdate}
        onPosition={positionUpdate}
        onFootstep={playFootstep}
      />
      <div className="scene-vignette" />
      <div className="sky-grain" />

      {(phase === "locked" || phase === "unlocking") && (
        <div className={`lock-layer ${phase === "unlocking" ? "is-opening" : ""}`}>
          <div className="lock-decoration deco-top-left"><span /><i /><b /></div>
          <div className="lock-decoration deco-bottom-right"><span /><i /><b /></div>
          <header className="lock-brand">
            <div className="brand-emblem"><Glyph name="heart" size={19} /></div>
            <div><strong>همام <i>×</i> فوشه</strong><span>حكاية سحرية لليلة رأس السنة</span></div>
          </header>
          <div className="lock-content">
            <div className="lock-orbit" aria-hidden="true"><div className="orbit-ring orbit-one" /><div className="orbit-ring orbit-two" /><div className="lock-heart"><Glyph name="heart" size={37} /></div><span className="orbit-star star-a"><Glyph name="sparkle" size={14} /></span><span className="orbit-star star-b"><Glyph name="sparkle" size={11} /></span></div>
            <div className="private-tag"><span className="private-dot" /> حكاية خاصة جداً</div>
            <h1>هناك عالم صغير<br /><em>صُنع لشخص واحد فقط...</em><span className="little-heart">♥</span></h1>
            <p className="lock-subline">إذا كنتِ فوشه، فالمفاجأة تنتظركِ خلف هذا الباب.</p>
            <form className="password-form" onSubmit={unlock}>
              <label htmlFor="secret-key">مفتاح الدخول</label>
              <div className={`password-field ${passwordError ? "has-error" : ""}`}>
                <input id="secret-key" type="password" value={password} onChange={(event) => { setPassword(event.target.value); setPasswordError(""); }} autoComplete="off" spellCheck={false} placeholder="اكتبي كلمة السرّ السرّية" aria-label="كلمة السر السرية" dir="ltr" />
                <span className="password-lock-icon"><Icon name="lock" size={17} /></span>
              </div>
              {passwordError && <div className="password-error" role="alert">{passwordError}</div>}
              <button className="primary-button unlock-button" type="submit" disabled={!password.trim() || phase === "unlocking"}>
                <span>افتحي الباب</span><span className="button-arrow"><Icon name="arrow" size={17} /></span>
              </button>
            </form>
            <div className="lock-footnote"><span className="lock-footnote-line" /> مفاجأة صغيرة، من قلب كبير <span className="lock-footnote-line" /></div>
          </div>
          <div className="lock-bottom"><span><Icon name="door" size={14} /> مدخل خاص</span><i /> <span>ليلة لا تشبه أي ليلة</span></div>
          {phase === "unlocking" && <div className="opening-flare"><span className="flare-heart"><Glyph name="heart" size={54} /></span><span>تُفتح الحكاية…</span></div>}
        </div>
      )}

      {(phase === "story" || phase === "game" || phase === "cinematic" || phase === "final") && (
        <>
          {(phase === "game" || phase === "cinematic" || phase === "final") && (
            <header className="hud-top">
              <div className="hud-brand">
                <div className="hud-brand-icon"><Glyph name="sparkle" size={17} /></div>
                <div><strong>همام <span>×</span> فوشه</strong><small>ليلة من ألف نجمة</small></div>
              </div>
              <div className="chapter-track" aria-label={`الفصل ${chapter + 1} من خمسة`}>
                <div className="track-caption"><span>رحلتجِ</span><b>الفصل {numberAr(Math.min(chapter + 1, 5))} <i>/ ٥</i></b></div>
                <div className="track-dots">{[0, 1, 2, 3, 4].map((index) => <span key={index} className={`${chapter >= index ? "done" : ""} ${chapter === index ? "current" : ""}`} />)}</div>
              </div>
              <div className="hud-actions">
                <button className={`hud-icon-button ${musicOn ? "is-on" : ""}`} onClick={onAudioMusic} aria-label={musicOn ? "إيقاف الموسيقى" : "تشغيل الموسيقى"} title={musicOn ? "الموسيقى تعمل" : "الموسيقى متوقفة"}><Icon name={musicOn ? "music" : "musicOff"} size={17} /></button>
                <button className={`hud-icon-button ${effectsOn ? "is-on" : ""}`} onClick={onAudioEffects} aria-label={effectsOn ? "إيقاف المؤثرات" : "تشغيل المؤثرات"} title={effectsOn ? "المؤثرات تعمل" : "المؤثرات متوقفة"}><Icon name={effectsOn ? "sound" : "soundOff"} size={17} /></button>
                {phase === "game" && <button className="hud-icon-button pause-button" onClick={() => setModal("pause")} aria-label="إيقاف مؤقت" title="استراحة"><Icon name="pause" size={16} /></button>}
              </div>
            </header>
          )}

          {phase === "game" && (
            <>
              <aside className="mission-panel">
                <div className="panel-motif"><span /><i /></div>
                <div className="mission-eyebrow"><span className="chapter-spark"><Glyph name="sparkle" size={13} /></span>{currentChapter.eyebrow}</div>
                <h2>{currentChapter.title}</h2>
                <p className="mission-copy">{currentChapter.objective}</p>
                <div className="mission-progress">
                  <div className="progress-label"><span>{chapter === 1 ? (starCount >= 3 && !heartDone ? "تحدّي القلوب" : "النجوم التي وجدتيها") : chapter === 2 ? "الرسائل التي قرأتيها" : "قلب المدينة"}</span><b>{chapter === 1 ? (heartDone ? "✓" : starCount >= 3 ? `${numberAr(0)} / ${numberAr(12)}` : `${numberAr(starCount)} / ٣`) : chapter === 2 ? `${numberAr(wishCount)} / ٢` : puzzleDone ? "✓" : "..."}</b></div>
                  <div className="progress-rail"><span style={{ width: `${chapter === 1 ? (heartDone ? 100 : starCount >= 3 ? 72 : (starCount / 3) * 65) : chapter === 2 ? (wishCount / 2) * 68 : puzzleDone ? 100 : 28}%` }} /></div>
                </div>
                <div className="mission-divider"><span /><Glyph name="sparkle" size={11} /><span /></div>
                <div className="mission-footer"><span className="footer-heart"><Glyph name="heart" size={13} /></span><span>{chapter === 1 ? (starCount >= 3 && !heartDone ? "القلوب الوردية تحب السرعة" : "كل نجمة تضيء دربجِ") : chapter === 2 ? "رسالة ثانية تنتظر اكتشافجِ" : "استمعي إلى إيقاع النجوم"}</span></div>
              </aside>

              <div className="collectible-counter">
                <span className="counter-icon"><Glyph name="star" size={15} /></span>
                <span>{numberAr(starCount)} <small>نجوم</small></span>
                <i />
                <span className="counter-heart"><Glyph name="heart" size={13} /></span>
                <span>{heartDone ? numberAr(12) : numberAr(0)} <small>قلوب</small></span>
              </div>
              <div className="mini-map-card" aria-label="خريطة الساحة">
                <div className="mini-map-head"><span><Icon name="compass" size={13} /> دليل الميدان</span><small>أنتِ هنا</small></div>
                <div className="mini-map-view">
                  <span className="map-route map-route-one" /><span className="map-route map-route-two" />
                  <span className="map-fountain-dot" title="النافورة" />
                  {currentItems.map((item) => <span key={item.id} className={`map-target ${item.type === "star" ? "star-target" : "wish-target"}`} style={{ left: `${((item.x + 6) / 12) * 100}%`, top: `${((5 - item.z) / 9.8) * 100}%` }} />)}
                  <span className="map-player-dot" style={{ left: `${((position.x + 6) / 12) * 100}%`, top: `${((5 - position.z) / 9.8) * 100}%` }} />
                </div>
                <div className="mini-map-legend"><span><i className="legend-player" />فوشه</span><span><i className="legend-target" />الهدف</span></div>
              </div>

              <div className="compass-hint"><span className="compass-icon"><Icon name="compass" size={17} /></span><span>{nearbyId ? "وصلتِ إلى رسالة متوهّجة" : chapter === 1 ? "اتبعي الوهج الذهبي" : chapter === 2 ? "اتبعي بريق الرسائل" : "الميدان أمامجِ"}</span><span className="compass-pulse" /></div>

              <div className="controls-note"><span>تحكّم</span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd><i>أو</i><span className="note-pointer">لوحة اللمس</span></div>
              <ControlPad inputRef={inputRef} interact={interact} canInteract={Boolean(nearbyId) && chapter === 2} runToggle={runningToggle} onJump={handleJump} />

              {toast && <div className="toast-message" role="status"><span><Glyph name="sparkle" size={15} /></span>{toast}</div>}
            </>
          )}

          {phase === "cinematic" && <div className={`cinematic-caption cinematic-${finalStage}`}><span className="cinematic-kicker">الفصل الأخير · الموعد السرّي</span><p>{cinematicCaptions[finalStage] || "تقترب اللحظة التي انتظرتها المدينة…"}</p><div className="cinematic-progress"><span style={{ width: `${Math.min(100, (finalStage / 7) * 100)}%` }} /></div></div>}
          {phase === "final" && <div className="final-title-glow"><span className="final-title-ar">سنة جديدة سعيدة يا فوشه</span><strong>HAPPY NEW YEAR,<br /><em>MY FOSHA</em><span>♥</span></strong><div className="title-sparkles"><i /><i /><i /><i /><i /></div></div>}
        </>
      )}

      {modal === "invitation" && (
        <ModalFrame label={modalLabel(modal)} className="invitation-modal">
          <div className="invitation-stamp"><span className="stamp-glow"><Icon name="letter" size={25} /></span><span className="stamp-ring" /></div>
          <span className="eyebrow invitation-eyebrow">إلى فوشه، عند أول نجمة</span>
          <h1 className="modal-title">دعوة إلى<br /><em>ليلة لا تُنسى</em></h1>
          <div className="dialogue-quote"><span className="quote-mark">“</span><p>مرحباً فوشه... هناك مفاجأة تنتظركِ الليلة، لكن عليكِ اكتشاف الطريق بنفسكِ.</p><span className="quote-sign">— همام</span></div>
          <div className="invite-hint"><span className="hint-dot" /> لا أحد يرافقجِ في الطريق… لكن المدينة مليانة إشارات حب.</div>
          <button className="primary-button modal-primary" onClick={enterAdventure}><span>ابدئي المغامرة</span><span className="button-arrow"><Icon name="arrow" size={17} /></span></button>
          <div className="modal-bottom-note"><span>الفصل ١</span><i /> الدعوة الغامضة</div>
        </ModalFrame>
      )}

      {modal === "heart" && (
        <ModalFrame label={modalLabel(modal)} className="game-modal collector-modal">
          <div className="modal-game-heading"><span className="game-heading-icon pink"><Glyph name="heart" size={18} /></span><div><span className="eyebrow">مهمّة جانبية · محطة النجوم</span><h2>اجمعي القلوب</h2></div></div>
          <HeartCollector audio={audio} onComplete={handleHeartComplete} />
        </ModalFrame>
      )}

      {modal === "wishMessage" && (
        <ModalFrame label={modalLabel(modal)} className="message-modal">
          <div className="message-orbit"><span><Glyph name="heart" size={24} /></span><i /><i /><i /></div>
          <span className="eyebrow">وجدتِ رسالة مخبّأة</span>
          <h2 className="modal-title small-title">كلمات من <em>همام</em></h2>
          <blockquote className="love-message">{lastMessage}</blockquote>
          <div className="message-signature"><span /> مكتوبة خصيصاً لجِ <span /></div>
          <button className="primary-button modal-primary" onClick={() => { setModal(null); audio?.tap(); }}><span>احتفظي بها بقلبجِ</span><span className="button-arrow"><Icon name="arrow" size={17} /></span></button>
        </ModalFrame>
      )}

      {modal === "memory" && (
        <ModalFrame label={modalLabel(modal)} className="game-modal memory-modal">
          <div className="modal-game-heading"><span className="game-heading-icon gold"><Glyph name="sparkle" size={18} /></span><div><span className="eyebrow">مهمّة جانبية · بعد الرسائل</span><h2>ذاكرة المحبة</h2></div></div>
          <MemoryGame audio={audio} onComplete={handleMemoryComplete} />
        </ModalFrame>
      )}

      {modal === "puzzle" && (
        <ModalFrame label={modalLabel(modal)} className="game-modal puzzle-modal">
          <div className="modal-game-heading"><span className="game-heading-icon blue"><Glyph name="star" size={18} /></span><div><span className="eyebrow">مهمّة الفصل الرابع · سرّ الميدان</span><h2>لغز النجوم</h2></div></div>
          <StarPuzzle audio={audio} onComplete={handlePuzzleComplete} />
        </ModalFrame>
      )}

      {modal === "wishChoice" && (
        <ModalFrame label={modalLabel(modal)} className="wish-modal">
          <div className="wish-top-decoration"><span className="wish-moon"><Glyph name="moon" size={26} /></span><span className="wish-sparkle a"><Glyph name="sparkle" size={13} /></span><span className="wish-sparkle b"><Glyph name="sparkle" size={10} /></span></div>
          <span className="eyebrow">المهمّة الأخيرة · اختاري نجمتجِ</span>
          <h2 className="modal-title">أيُّ أمنية<br /><em>تأخذينها معكِ؟</em></h2>
          <p className="wish-instruction">كل نجمة تحمل كلمة مختلفة من همام.</p>
          <div className="wish-options">
            {wishOptions.map((wish, index) => (
              <button type="button" key={wish.id} className={`wish-option ${wishChoice === wish.id ? "chosen" : ""}`} onClick={() => chooseWish(wish.id)}>
                <span className={`wish-option-star star-color-${index}`}><Glyph name="star" size={20} /></span>
                <span className="wish-option-text"><b>{["نجمة الفرح", "نجمة القمر", "نجمة الدفء"][index]}</b><small>{wishChoice === wish.id ? wish.message : "المسي لتنكشف الأمنية"}</small></span>
                <span className="wish-option-check">{wishChoice === wish.id ? <Icon name="check" size={17} /> : <span className="wish-radio" />}</span>
              </button>
            ))}
          </div>
          <button className="primary-button modal-primary" onClick={startFinale} disabled={!wishChoice}><span>اتبعي درب القلوب</span><span className="button-arrow"><Icon name="arrow" size={17} /></span></button>
          <div className="modal-bottom-note"><span>وصلتِ إلى الفصل الأخير</span><i /> موعد سرّي</div>
        </ModalFrame>
      )}

      {modal === "pause" && (
        <ModalFrame label={modalLabel(modal)} className="pause-modal">
          <div className="pause-emblem"><span><Glyph name="heart" size={24} /></span></div>
          <span className="eyebrow">خذي نفساً… النجوم تنتظرجِ</span>
          <h2 className="modal-title small-title">استراحة <em>قصيرة</em></h2>
          <div className="pause-settings">
            <div className="setting-row"><span className="setting-icon"><Icon name={musicOn ? "music" : "musicOff"} size={18} /></span><div className="setting-info"><b>الموسيقى</b><small>لحن هادئ من تأليف هذه الحكاية</small></div><button className={`switch ${musicOn ? "on" : ""}`} onClick={() => setMusicOn((value) => !value)} aria-label="تبديل الموسيقى"><i /></button></div>
            <div className="setting-row"><span className="setting-icon"><Icon name={effectsOn ? "sound" : "soundOff"} size={18} /></span><div className="setting-info"><b>المؤثرات الصوتية</b><small>أصوات النجوم والقلوب</small></div><button className={`switch ${effectsOn ? "on" : ""}`} onClick={() => setEffectsOn((value) => !value)} aria-label="تبديل المؤثرات"><i /></button></div>
            <div className="volume-row"><span className="setting-icon"><Icon name="volume" size={18} /></span><label htmlFor="volume-slider">مستوى الصوت</label><input id="volume-slider" type="range" min="0" max="1" step="0.01" value={volume} onChange={(event) => setVolume(Number(event.target.value))} /><span>{Math.round(volume * 100)}٪</span></div>
          </div>
          <div className="pause-actions"><button className="primary-button modal-primary" onClick={() => { setModal(null); audio?.tap(); }}><span>كمّلي الرحلة</span><span className="button-arrow"><Icon name="play" size={16} /></span></button><button className="secondary-button" onClick={restart}><Icon name="restart" size={16} /> ابدئي من جديد</button></div>
          <div className="pause-tip"><span><Glyph name="sparkle" size={13} /></span> تقدّمجِ محفوظ، وما راح يضيع شيء.</div>
        </ModalFrame>
      )}

      {modal === "final" && (
        <ModalFrame label={modalLabel(modal)} className="final-modal">
          <div className="final-letter-decoration"><span className="final-heart"><Glyph name="heart" size={23} /></span><span className="final-spiral" /></div>
          <span className="eyebrow">إلى أجمل صدفة في حياتي</span>
          <h2 className="modal-title final-message-heading">رسالة من <em>همام</em></h2>
          <div className="final-message-scroll"><p>{finaleMessage}</p></div>
          <div className="final-title-lockup"><small>بداية سنة جديدة، وحكاية أجمل</small><strong>HAPPY NEW YEAR,<br /><em>MY FOSHA</em> <b>♥</b></strong><div className="final-title-stars"><i /><i /><i /><i /><i /><i /><i /></div></div>
          <button className="primary-button modal-primary final-restart" onClick={restart}><span>أعيدي عيش الحكاية</span><span className="button-arrow"><Icon name="restart" size={16} /></span></button>
          <div className="final-footnote">كل عام وانتي بخير يا فوشه <span>·</span> من همام بكل الحب</div>
        </ModalFrame>
      )}
    </main>
  );
}
