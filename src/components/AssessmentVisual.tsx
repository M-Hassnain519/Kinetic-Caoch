import React from 'react';

export type AssessmentVisualKey =
  // Push-up variations
  | 'pushup_wall'
  | 'pushup_incline'
  | 'pushup_knee'
  | 'pushup_standard'
  // Pull-up abilities
  | 'pullup_hang'
  | 'pullup_assisted'
  | 'pullup_negative'
  | 'pullup_strict'
  // Equipment
  | 'equip_none'
  | 'equip_mat'
  | 'equip_band'
  | 'equip_chair'
  | 'equip_bar'
  | 'equip_rings'
  | 'equip_wall'
  // Comfort & joint states
  | 'comfort_good'
  | 'comfort_mild'
  | 'comfort_stairs'
  | 'comfort_sensitive'
  | 'comfort_bar_awkward'
  | 'comfort_foot_tire'
  | 'comfort_foot_ache'
  // Activity & load levels
  | 'activity_seated'
  | 'activity_walk'
  | 'activity_moderate'
  | 'activity_active'
  | 'activity_standing'
  | 'activity_run'
  | 'activity_weights'
  | 'activity_push_pull'
  // Experience & intensity
  | 'level_beginner'
  | 'level_intermediate'
  | 'level_advanced'
  // Full body focus & baseline refs
  | 'focus_strength'
  | 'focus_endurance'
  | 'focus_mobility'
  | 'focus_gentle'
  | 'ref_squat'
  | 'ref_plank';

interface AssessmentVisualProps {
  visualKey: AssessmentVisualKey;
  selected?: boolean;
  className?: string;
}

const STROKE_ACCENT = 'var(--kc-accent-stroke)';
const STROKE_SOFT = 'var(--kc-accent-stroke-soft)';
const JOINT_FILL = 'var(--kc-joint-fill)';

function Floor({ y = 82 }: { y?: number }) {
  return (
    <line
      x1="14"
      y1={y}
      x2="146"
      y2={y}
      stroke="currentColor"
      strokeOpacity="0.2"
      strokeWidth="2"
      strokeLinecap="round"
    />
  );
}

function Joint({ cx, cy, accent = false }: { cx: number; cy: number; accent?: boolean }) {
  return (
    <circle
      cx={cx}
      cy={cy}
      r="2.8"
      fill={JOINT_FILL}
      stroke={accent ? STROKE_ACCENT : 'currentColor'}
      strokeWidth="1.6"
    />
  );
}

function Head({ cx, cy, r = 7 }: { cx: number; cy: number; r?: number }) {
  return (
    <circle
      cx={cx}
      cy={cy}
      r={r}
      fill="currentColor"
      fillOpacity="0.14"
      stroke="currentColor"
      strokeWidth="2"
    />
  );
}

function Limb({
  x1,
  y1,
  x2,
  y2,
  w = 6,
  accent = false,
}: {
  x1: number | string;
  y1: number | string;
  x2: number | string;
  y2: number | string;
  w?: number | string;
  accent?: boolean;
}) {
  return (
    <line
      x1={x1}
      y1={y1}
      x2={x2}
      y2={y2}
      stroke={accent ? STROKE_ACCENT : 'currentColor'}
      strokeWidth={w}
      strokeLinecap="round"
    />
  );
}

function renderScene(key: AssessmentVisualKey): React.ReactNode {
  switch (key) {
    /* ────────── PUSH-UP VARIATIONS ────────── */
    case 'pushup_wall':
      return (
        <>
          <Floor y={84} />
          {/* Vertical wall */}
          <rect x="118" y="14" width="12" height="70" rx="2" fill="currentColor" fillOpacity="0.12" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.5" />
          {/* Standing angled torso leaning into wall */}
          <Limb x1="68" y1="82" x2="78" y2="54" w={6} />
          <Limb x1="78" y1="54" x2="88" y2="32" w={7.5} accent />
          {/* Arms reaching horizontally to wall */}
          <Limb x1="88" y1="34" x2="117" y2="38" w={5} accent />
          <Head cx={91} cy={22} r={6.5} />
          <Joint cx={88} cy={34} accent />
          <Joint cx={78} cy={54} />
          <Joint cx={68} cy={82} />
        </>
      );

    case 'pushup_incline':
      return (
        <>
          <Floor y={84} />
          {/* Elevated bench/box */}
          <rect x="98" y="54" width="38" height="6" rx="2" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.5" />
          <line x1="104" y1="60" x2="104" y2="84" stroke="currentColor" strokeOpacity="0.45" strokeWidth="2.5" strokeLinecap="round" />
          <line x1="130" y1="60" x2="130" y2="84" stroke="currentColor" strokeOpacity="0.45" strokeWidth="2.5" strokeLinecap="round" />
          {/* Angled straight body line to bench */}
          <Limb x1="34" y1="81" x2="68" y2="59" w={6.5} />
          <Limb x1="68" y1="59" x2="98" y2="38" w={7.5} accent />
          {/* Supporting arm */}
          <Limb x1="98" y1="38" x2="109" y2="53" w={5} accent />
          <Head cx={108} cy={29} r={6.5} />
          <Joint cx={98} cy={38} accent />
          <Joint cx={68} cy={59} />
          <Joint cx={34} cy={81} />
        </>
      );

    case 'pushup_knee':
      return (
        <>
          <Floor y={84} />
          {/* Mat under knees */}
          <rect x="30" y="79" width="46" height="5" rx="2" fill={STROKE_SOFT} stroke={STROKE_ACCENT} strokeOpacity="0.5" strokeWidth="1.2" />
          {/* Lower legs tucked up behind knees */}
          <Limb x1="32" y1="63" x2="54" y2="78" w={5.5} />
          {/* Thighs + straight torso from knees to shoulders */}
          <Limb x1="54" y1="78" x2="80" y2="62" w={6.5} />
          <Limb x1="80" y1="62" x2="112" y2="52" w={7.5} accent />
          {/* Arms planted on floor */}
          <Limb x1="112" y1="52" x2="115" y2="80" w={5} accent />
          <Head cx={125} cy={46} r={6.5} />
          <Joint cx={112} cy={52} accent />
          <Joint cx={80} cy={62} />
          <Joint cx={54} cy={78} accent />
        </>
      );

    case 'pushup_standard':
      return (
        <>
          <Floor y={84} />
          {/* Straight rigid plank toes to shoulder */}
          <Limb x1="28" y1="81" x2="72" y2="65" w={6.5} />
          <Limb x1="72" y1="65" x2="114" y2="50" w={7.5} accent />
          {/* Vertical planted arms */}
          <Limb x1="114" y1="50" x2="116" y2="80" w={5} accent />
          {/* Planted toes */}
          <Limb x1="24" y1="82" x2="31" y2="82" w={4} />
          <Head cx={127} cy={45} r={6.5} />
          <Joint cx={114} cy={50} accent />
          <Joint cx={72} cy={65} />
          <Joint cx={28} cy={81} />
        </>
      );

    /* ────────── PULL-UP ABILITIES ────────── */
    case 'pullup_hang':
      return (
        <>
          {/* Overhead bar */}
          <line x1="36" y1="18" x2="124" y2="18" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
          {/* Straight arms hanging */}
          <Limb x1="68" y1="19" x2="73" y2="41" w={4.5} accent />
          <Limb x1="92" y1="19" x2="87" y2="41" w={4.5} accent />
          <Head cx={80} cy={31} r={6.5} />
          {/* Hanging torso & relaxed legs */}
          <Limb x1="80" y1="41" x2="80" y2="64" w={7.5} />
          <Limb x1="76" y1="64" x2="74" y2="86" w={5} />
          <Limb x1="84" y1="64" x2="86" y2="86" w={5} />
          <Joint cx={73} cy={41} accent />
          <Joint cx={87} cy={41} accent />
        </>
      );

    case 'pullup_assisted':
      return (
        <>
          {/* Overhead bar */}
          <line x1="36" y1="18" x2="124" y2="18" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
          {/* Resistance band loop supporting knee */}
          <path d="M 80 18 C 60 44, 62 72, 80 72 C 98 72, 100 44, 80 18" fill="none" stroke={STROKE_ACCENT} strokeWidth="2.5" strokeDasharray="4 2.5" />
          {/* Slightly bent pulling arms */}
          <Limb x1="68" y1="19" x2="64" y2="31" w={4.5} />
          <Limb x1="64" y1="31" x2="73" y2="39" w={4.5} />
          <Limb x1="92" y1="19" x2="96" y2="31" w={4.5} />
          <Limb x1="96" y1="31" x2="87" y2="39" w={4.5} />
          <Head cx={80} cy={30} r={6} />
          <Limb x1="80" y1="39" x2="80" y2="61" w={7} />
          {/* One foot in band */}
          <Limb x1="80" y1="61" x2="80" y2="73" w={5.5} accent />
          <Limb x1="77" y1="61" x2="71" y2="84" w={4.5} />
          <Joint cx={73} cy={39} />
          <Joint cx={87} cy={39} />
        </>
      );

    case 'pullup_negative':
      return (
        <>
          {/* Overhead bar */}
          <line x1="36" y1="22" x2="124" y2="22" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
          {/* Arms half-bent lowering slowly */}
          <Limb x1="66" y1="23" x2="59" y2="34" w={4.5} accent />
          <Limb x1="59" y1="34" x2="73" y2="36" w={4.5} accent />
          <Limb x1="94" y1="23" x2="101" y2="34" w={4.5} accent />
          <Limb x1="101" y1="34" x2="87" y2="36" w={4.5} accent />
          <Head cx={80} cy={22} r={6.5} />
          <Limb x1="80" y1="34" x2="80" y2="57" w={7.5} />
          <Limb x1="76" y1="57" x2="75" y2="78" w={5} />
          <Limb x1="84" y1="57" x2="85" y2="78" w={5} />
          {/* Downward slow-lower arrow */}
          <line x1="120" y1="40" x2="120" y2="68" stroke={STROKE_ACCENT} strokeWidth="2.2" strokeLinecap="round" />
          <path d="M 115 62 L 120 69 L 125 62" fill="none" stroke={STROKE_ACCENT} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </>
      );

    case 'pullup_strict':
      return (
        <>
          {/* Overhead bar */}
          <line x1="36" y1="30" x2="124" y2="30" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
          {/* Bent pulling arms with chin clearly over bar */}
          <Limb x1="65" y1="30" x2="56" y2="44" w={4.8} accent />
          <Limb x1="56" y1="44" x2="72" y2="36" w={4.8} accent />
          <Limb x1="95" y1="30" x2="104" y2="44" w={4.8} accent />
          <Limb x1="104" y1="44" x2="88" y2="36" w={4.8} accent />
          {/* Chin above bar */}
          <Head cx={80} cy={18} r={6.8} />
          <Limb x1="80" y1="30" x2="80" y2="56" w={7.5} accent />
          <Limb x1="76" y1="56" x2="76" y2="82" w={5} />
          <Limb x1="84" y1="56" x2="84" y2="82" w={5} />
          <Joint cx={72} cy={36} accent />
          <Joint cx={88} cy={36} accent />
        </>
      );

    /* ────────── EQUIPMENT ────────── */
    case 'equip_none':
      return (
        <>
          <Floor y={84} />
          <Head cx={80} cy={22} r={7} />
          <Limb x1="80" y1="31" x2="80" y2="54" w={8} accent />
          <Limb x1="71" y1="36" x2="60" y2="50" w={4.8} />
          <Limb x1="89" y1="36" x2="100" y2="50" w={4.8} />
          <Limb x1="76" y1="54" x2="69" y2="81" w={5.5} />
          <Limb x1="84" y1="54" x2="91" y2="81" w={5.5} />
          <Joint cx={80} cy={33} accent />
        </>
      );

    case 'equip_mat':
      return (
        <>
          <Floor y={84} />
          {/* Unrolled exercise mat */}
          <path d="M 32 70 L 116 70 L 128 80 L 44 80 Z" fill={STROKE_SOFT} stroke={STROKE_ACCENT} strokeWidth="2" strokeLinejoin="round" />
          {/* Rolled end */}
          <ellipse cx="38" cy="75" rx="6" ry="7" fill={JOINT_FILL} stroke={STROKE_ACCENT} strokeWidth="2" />
          <ellipse cx="38" cy="75" rx="2.5" ry="3" fill={STROKE_ACCENT} fillOpacity="0.4" />
          {/* Subtle grip lines */}
          <line x1="60" y1="74" x2="108" y2="74" stroke={STROKE_ACCENT} strokeOpacity="0.4" strokeWidth="1.2" strokeLinecap="round" />
        </>
      );

    case 'equip_band':
      return (
        <>
          {/* Loop resistance band */}
          <ellipse cx="80" cy="52" rx="34" ry="18" fill={STROKE_SOFT} stroke={STROKE_ACCENT} strokeWidth="5" />
          <ellipse cx="80" cy="52" rx="26" ry="11" fill={JOINT_FILL} stroke={STROKE_ACCENT} strokeOpacity="0.35" strokeWidth="1.5" />
          {/* Tension chevrons */}
          <path d="M 40 52 L 31 52 M 120 52 L 129 52" stroke="currentColor" strokeOpacity="0.45" strokeWidth="2" strokeLinecap="round" />
          <path d="M 35 48 L 30 52 L 35 56 M 125 48 L 130 52 L 125 56" fill="none" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </>
      );

    case 'equip_chair':
      return (
        <>
          <Floor y={84} />
          {/* Chair back & seat */}
          <line x1="56" y1="26" x2="56" y2="83" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" />
          <line x1="56" y1="54" x2="104" y2="54" stroke={STROKE_ACCENT} strokeWidth="5.5" strokeLinecap="round" />
          <line x1="100" y1="54" x2="100" y2="83" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" />
          <line x1="56" y1="68" x2="100" y2="68" stroke="currentColor" strokeOpacity="0.35" strokeWidth="2" />
        </>
      );

    case 'equip_bar':
      return (
        <>
          {/* Doorframe uprights */}
          <line x1="36" y1="16" x2="36" y2="84" stroke="currentColor" strokeOpacity="0.3" strokeWidth="5" strokeLinecap="round" />
          <line x1="124" y1="16" x2="124" y2="84" stroke="currentColor" strokeOpacity="0.3" strokeWidth="5" strokeLinecap="round" />
          {/* Solid horizontal bar */}
          <line x1="32" y1="30" x2="128" y2="30" stroke={STROKE_ACCENT} strokeWidth="5.5" strokeLinecap="round" />
          {/* Grip pads */}
          <line x1="52" y1="30" x2="66" y2="30" stroke="currentColor" strokeWidth="7" strokeLinecap="round" />
          <line x1="94" y1="30" x2="108" y2="30" stroke="currentColor" strokeWidth="7" strokeLinecap="round" />
        </>
      );

    case 'equip_rings':
      return (
        <>
          <line x1="34" y1="16" x2="126" y2="16" stroke="currentColor" strokeOpacity="0.4" strokeWidth="4" strokeLinecap="round" />
          {/* Straps */}
          <line x1="58" y1="16" x2="58" y2="48" stroke="currentColor" strokeWidth="2.8" />
          <line x1="102" y1="16" x2="102" y2="48" stroke="currentColor" strokeWidth="2.8" />
          {/* Rings */}
          <circle cx="58" cy="59" r="12" fill="none" stroke={STROKE_ACCENT} strokeWidth="4.5" />
          <circle cx="102" cy="59" r="12" fill="none" stroke={STROKE_ACCENT} strokeWidth="4.5" />
        </>
      );

    case 'equip_wall':
      return (
        <>
          <Floor y={84} />
          <rect x="64" y="18" width="52" height="66" rx="3" fill="currentColor" fillOpacity="0.08" stroke="currentColor" strokeOpacity="0.45" strokeWidth="2" />
          <line x1="64" y1="40" x2="116" y2="40" stroke="currentColor" strokeOpacity="0.18" strokeWidth="1.5" />
          <line x1="64" y1="62" x2="116" y2="62" stroke="currentColor" strokeOpacity="0.18" strokeWidth="1.5" />
          <line x1="90" y1="18" x2="90" y2="40" stroke="currentColor" strokeOpacity="0.18" strokeWidth="1.5" />
          <line x1="78" y1="40" x2="78" y2="62" stroke="currentColor" strokeOpacity="0.18" strokeWidth="1.5" />
          <line x1="100" y1="62" x2="100" y2="84" stroke="currentColor" strokeOpacity="0.18" strokeWidth="1.5" />
          <path d="M 46 50 L 60 50 M 54 44 L 60 50 L 54 56" fill="none" stroke={STROKE_ACCENT} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      );

    /* ────────── COMFORT & JOINT STATES ────────── */
    case 'comfort_good':
      return (
        <>
          <circle cx="80" cy="50" r="24" fill={STROKE_SOFT} stroke={STROKE_ACCENT} strokeWidth="2.5" />
          <path d="M 68 50 L 76 58 L 93 41" fill="none" stroke={STROKE_ACCENT} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        </>
      );

    case 'comfort_mild':
      return (
        <>
          <circle cx="80" cy="50" r="24" fill="currentColor" fillOpacity="0.06" stroke="currentColor" strokeOpacity="0.4" strokeWidth="2.2" />
          <path d="M 62 52 Q 71 42 80 52 T 98 52" fill="none" stroke={STROKE_ACCENT} strokeWidth="3.5" strokeLinecap="round" />
        </>
      );

    case 'comfort_stairs':
      return (
        <>
          <path d="M 28 80 L 56 80 L 56 62 L 84 62 L 84 44 L 112 44 L 112 26 L 134 26" fill="none" stroke="currentColor" strokeOpacity="0.55" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
          {/* Knee bend highlight stepping up */}
          <Limb x1="70" y1="60" x2="72" y2="42" w={5.5} accent />
          <Limb x1="72" y1="42" x2="88" y2="42" w={5.5} accent />
          <Joint cx={72} cy={42} accent />
        </>
      );

    case 'comfort_sensitive':
      return (
        <>
          <path d="M 80 22 L 106 32 L 106 54 C 106 68 94 78 80 84 C 66 78 54 68 54 54 L 54 32 Z" fill={STROKE_SOFT} stroke={STROKE_ACCENT} strokeWidth="2.4" strokeLinejoin="round" />
          <path d="M 70 54 L 90 54 M 80 44 L 80 64" stroke={STROKE_ACCENT} strokeWidth="3.5" strokeLinecap="round" />
        </>
      );

    case 'comfort_bar_awkward':
      return (
        <>
          {/* Straight bar vs natural elbow angle arc */}
          <line x1="34" y1="30" x2="126" y2="30" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
          <Limb x1="64" y1="31" x2="58" y2="56" w={5} />
          <Limb x1="58" y1="56" x2="68" y2="78" w={5} accent />
          <Limb x1="96" y1="31" x2="102" y2="56" w={5} />
          <Limb x1="102" y1="56" x2="92" y2="78" w={5} accent />
          <Joint cx={58} cy={56} accent />
          <Joint cx={102} cy={56} accent />
        </>
      );

    case 'comfort_foot_tire':
    case 'comfort_foot_ache':
      return (
        <>
          <Floor y={78} />
          {/* Side profile foot arch */}
          <path d="M 32 75 C 32 58 46 52 58 58 L 96 68 C 110 70 124 72 128 75 L 32 75 Z" fill={key === 'comfort_foot_ache' ? 'currentColor' : STROKE_SOFT} fillOpacity={key === 'comfort_foot_ache' ? 0.14 : 1} stroke={key === 'comfort_foot_ache' ? 'currentColor' : STROKE_ACCENT} strokeWidth="2.5" strokeLinejoin="round" />
          {/* Arch highlight curve */}
          <path d="M 52 74 Q 76 62 100 74" fill="none" stroke={STROKE_ACCENT} strokeWidth="2.8" strokeLinecap="round" />
          {key === 'comfort_foot_ache' && (
            <circle cx="76" cy="68" r="8" fill={STROKE_SOFT} stroke={STROKE_ACCENT} strokeWidth="1.8" strokeDasharray="3 2" />
          )}
        </>
      );

    /* ────────── ACTIVITY & LOAD LEVELS ────────── */
    case 'activity_seated':
      return (
        <>
          <Floor y={84} />
          <line x1="52" y1="42" x2="52" y2="83" stroke="currentColor" strokeOpacity="0.35" strokeWidth="3" strokeLinecap="round" />
          <line x1="52" y1="60" x2="88" y2="60" stroke="currentColor" strokeOpacity="0.35" strokeWidth="3" strokeLinecap="round" />
          <Head cx={66} cy={27} r={6.5} />
          <Limb x1="65" y1="35" x2="65" y2="57" w={6.5} />
          <Limb x1="65" y1="57" x2="90" y2="57" w={6} accent />
          <Limb x1="90" y1="57" x2="92" y2="80" w={5.5} />
        </>
      );

    case 'activity_walk':
      return (
        <>
          <Floor y={84} />
          <Head cx={80} cy={21} r={6.5} />
          <Limb x1="80" y1="29" x2="77" y2="52" w={7} />
          <Limb x1="77" y1="52" x2="64" y2="81" w={5.5} accent />
          <Limb x1="77" y1="52" x2="94" y2="81" w={5.5} accent />
          <Limb x1="79" y1="35" x2="66" y2="49" w={4.5} />
          <Limb x1="79" y1="35" x2="92" y2="48" w={4.5} />
        </>
      );

    case 'activity_moderate':
      return (
        <>
          <Floor y={84} />
          {/* 3 rising rhythm bars */}
          <rect x="44" y="58" width="16" height="24" rx="4" fill={STROKE_SOFT} stroke={STROKE_ACCENT} strokeWidth="2" />
          <rect x="72" y="42" width="16" height="40" rx="4" fill={STROKE_SOFT} stroke={STROKE_ACCENT} strokeWidth="2" />
          <rect x="100" y="28" width="16" height="54" rx="4" fill="currentColor" fillOpacity="0.08" stroke="currentColor" strokeOpacity="0.3" strokeWidth="2" />
        </>
      );

    case 'activity_active':
      return (
        <>
          <Floor y={84} />
          <rect x="38" y="60" width="14" height="22" rx="3" fill={STROKE_SOFT} stroke={STROKE_ACCENT} strokeWidth="2" />
          <rect x="61" y="46" width="14" height="36" rx="3" fill={STROKE_SOFT} stroke={STROKE_ACCENT} strokeWidth="2" />
          <rect x="84" y="34" width="14" height="48" rx="3" fill={STROKE_SOFT} stroke={STROKE_ACCENT} strokeWidth="2" />
          <rect x="107" y="22" width="14" height="60" rx="3" fill={STROKE_ACCENT} fillOpacity="0.28" stroke={STROKE_ACCENT} strokeWidth="2" />
        </>
      );

    case 'activity_standing':
      return (
        <>
          <Floor y={84} />
          <Head cx={80} cy={20} r={6.5} />
          <Limb x1="80" y1="28" x2="80" y2="52" w={7.5} accent />
          <Limb x1="76" y1="52" x2="75" y2="81" w={5.5} />
          <Limb x1="84" y1="52" x2="85" y2="81" w={5.5} />
          {/* Time arc / clock badge */}
          <circle cx="116" cy="36" r="11" fill={STROKE_SOFT} stroke={STROKE_ACCENT} strokeWidth="1.8" />
          <path d="M 116 30 L 116 36 L 121 39" fill="none" stroke={STROKE_ACCENT} strokeWidth="1.8" strokeLinecap="round" />
        </>
      );

    case 'activity_run':
      return (
        <>
          <Floor y={84} />
          <Head cx={90} cy={23} r={6.5} />
          <Limb x1="85" y1="31" x2="72" y2="52" w={7} accent />
          <Limb x1="72" y1="52" x2="96" y2="62" w={5.2} accent />
          <Limb x1="96" y1="62" x2="94" y2="81" w={4.8} accent />
          <Limb x1="72" y1="52" x2="54" y2="67" w={5.2} />
          <Limb x1="54" y1="67" x2="40" y2="79" w={4.8} />
          <Limb x1="82" y1="37" x2="99" y2="43" w={4.5} />
          <Limb x1="82" y1="37" x2="62" y2="45" w={4.5} />
        </>
      );

    case 'activity_push_pull':
      return (
        <>
          <Floor y={84} />
          {/* Dual opposing push/pull directional arrows */}
          <path d="M 38 42 L 100 42 M 88 32 L 102 42 L 88 52" fill="none" stroke={STROKE_ACCENT} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M 122 64 L 60 64 M 72 54 L 58 64 L 72 74" fill="none" stroke="currentColor" strokeOpacity="0.65" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      );

    case 'activity_weights':
      return (
        <>
          {/* Clean balanced dumbbell silhouette */}
          <line x1="48" y1="50" x2="112" y2="50" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
          <rect x="36" y="34" width="12" height="32" rx="3" fill={STROKE_SOFT} stroke={STROKE_ACCENT} strokeWidth="2.5" />
          <rect x="26" y="40" width="9" height="20" rx="2.5" fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeOpacity="0.55" strokeWidth="2" />
          <rect x="112" y="34" width="12" height="32" rx="3" fill={STROKE_SOFT} stroke={STROKE_ACCENT} strokeWidth="2.5" />
          <rect x="125" y="40" width="9" height="20" rx="2.5" fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeOpacity="0.55" strokeWidth="2" />
        </>
      );

    /* ────────── EXPERIENCE & LEVEL ────────── */
    case 'level_beginner':
      return (
        <>
          <rect x="46" y="60" width="16" height="20" rx="4" fill={STROKE_ACCENT} fillOpacity="0.32" stroke={STROKE_ACCENT} strokeWidth="2" />
          <rect x="72" y="46" width="16" height="34" rx="4" fill="currentColor" fillOpacity="0.06" stroke="currentColor" strokeOpacity="0.25" strokeWidth="1.8" />
          <rect x="98" y="32" width="16" height="48" rx="4" fill="currentColor" fillOpacity="0.06" stroke="currentColor" strokeOpacity="0.25" strokeWidth="1.8" />
        </>
      );

    case 'level_intermediate':
      return (
        <>
          <rect x="46" y="60" width="16" height="20" rx="4" fill={STROKE_ACCENT} fillOpacity="0.24" stroke={STROKE_ACCENT} strokeWidth="2" />
          <rect x="72" y="46" width="16" height="34" rx="4" fill={STROKE_ACCENT} fillOpacity="0.34" stroke={STROKE_ACCENT} strokeWidth="2" />
          <rect x="98" y="32" width="16" height="48" rx="4" fill="currentColor" fillOpacity="0.06" stroke="currentColor" strokeOpacity="0.25" strokeWidth="1.8" />
        </>
      );

    case 'level_advanced':
      return (
        <>
          <rect x="46" y="60" width="16" height="20" rx="4" fill={STROKE_ACCENT} fillOpacity="0.2" stroke={STROKE_ACCENT} strokeWidth="2" />
          <rect x="72" y="46" width="16" height="34" rx="4" fill={STROKE_ACCENT} fillOpacity="0.26" stroke={STROKE_ACCENT} strokeWidth="2" />
          <rect x="98" y="32" width="16" height="48" rx="4" fill={STROKE_ACCENT} fillOpacity="0.36" stroke={STROKE_ACCENT} strokeWidth="2" />
        </>
      );

    /* ────────── FULL BODY FOCUS & BASELINE REFS ────────── */
    case 'focus_strength':
      return (
        <>
          <line x1="48" y1="50" x2="112" y2="50" stroke="currentColor" strokeWidth="5.5" strokeLinecap="round" />
          <rect x="36" y="35" width="12" height="30" rx="3" fill={STROKE_SOFT} stroke={STROKE_ACCENT} strokeWidth="2.4" />
          <rect x="112" y="35" width="12" height="30" rx="3" fill={STROKE_SOFT} stroke={STROKE_ACCENT} strokeWidth="2.4" />
        </>
      );

    case 'focus_endurance':
      return (
        <>
          <path d="M 24 56 L 52 56 L 64 32 L 78 70 L 92 44 L 104 56 L 136 56" fill="none" stroke={STROKE_ACCENT} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      );

    case 'focus_mobility':
      return (
        <>
          <circle cx="80" cy="50" r="24" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2" strokeDasharray="4 4" />
          <path d="M 56 58 Q 80 22 104 58" fill="none" stroke={STROKE_ACCENT} strokeWidth="3.5" strokeLinecap="round" />
          <circle cx="56" cy="58" r="4" fill={JOINT_FILL} stroke={STROKE_ACCENT} strokeWidth="2.2" />
          <circle cx="104" cy="58" r="4" fill={JOINT_FILL} stroke={STROKE_ACCENT} strokeWidth="2.2" />
        </>
      );

    case 'focus_gentle':
      return (
        <>
          <circle cx="80" cy="50" r="26" fill={STROKE_SOFT} stroke={STROKE_ACCENT} strokeWidth="2" />
          <circle cx="80" cy="50" r="11" fill={JOINT_FILL} stroke={STROKE_ACCENT} strokeWidth="2.4" />
        </>
      );

    case 'ref_squat':
      return (
        <>
          <Floor y={84} />
          <Head cx={90} cy={28} r={6.5} />
          <Limb x1="86" y1="36" x2="66" y2="56" w={7.5} accent />
          <Limb x1="66" y1="56" x2="96" y2="62" w={6.2} accent />
          <Limb x1="96" y1="62" x2="88" y2="81" w={5.5} />
          <Limb x1="82" y1="40" x2="108" y2="42" w={4.5} />
          <Joint cx={96} cy={62} accent />
          <Joint cx={66} cy={56} />
        </>
      );

    case 'ref_plank':
      return (
        <>
          <Floor y={84} />
          <Limb x1="30" y1="79" x2="72" y2="68" w={6.5} />
          <Limb x1="72" y1="68" x2="112" y2="58" w={7.5} accent />
          {/* Forearm resting on floor */}
          <Limb x1="112" y1="58" x2="110" y2="79" w={5} accent />
          <Limb x1="110" y1="79" x2="124" y2="79" w={5} accent />
          <Head cx={125} cy={52} r={6.2} />
          <Joint cx={112} cy={58} accent />
          <Joint cx={72} cy={68} />
        </>
      );
  }
}

export const AssessmentVisual: React.FC<AssessmentVisualProps> = ({
  visualKey,
  selected = false,
  className = '',
}) => {
  return (
    <div
      className={`relative w-full aspect-[16/10] rounded-lg flex items-center justify-center overflow-hidden transition-colors ${
        selected
          ? 'bg-[var(--kc-accent-soft)] text-[var(--kc-ink)]'
          : 'bg-[var(--kc-surface-muted)] text-[var(--kc-ink-muted)]'
      } ${className}`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 160 96"
        className="w-full h-full p-1"
        role="presentation"
      >
        {renderScene(visualKey)}
      </svg>
    </div>
  );
};
