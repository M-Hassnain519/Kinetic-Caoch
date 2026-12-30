import React from 'react';
import type { VisualAssetKey } from '../types/fitness';

interface ExerciseVisualProps {
  visualKey: VisualAssetKey;
  exerciseId?: string;
  alt: string;
  className?: string;
  aspectClass?: string;
  /** Disable animation on calm overview thumbnails */
  animate?: boolean;
  /** Freeze animation smoothly while the workout is paused */
  paused?: boolean;
  /** Show concise start-to-movement cue underneath the figure */
  showCue?: boolean;
  /** Short instructional alternative if a visual demonstration is unavailable */
  fallbackText?: string;
}

type DemoId =
  | 'strict-pushup'
  | 'wall-pushup'
  | 'incline-pushup'
  | 'eccentric-pushup'
  | 'scapular-pushup'
  | 'diamond-pushup'
  | 'strict-pullup'
  | 'dead-hang'
  | 'scapular-pullup'
  | 'inverted-row'
  | 'negative-pullup'
  | 'bodyweight-squat'
  | 'split-squat'
  | 'glute-bridge'
  | 'wall-sit'
  | 'calf-raise'
  | 'forearm-plank'
  | 'dead-bug'
  | 'side-plank'
  | 'side-lying-clamshell'
  | 'spanish-tempo-hinge'
  | 'carrying-angle-grip-check'
  | 'band-external-rotation'
  | 'short-foot-doming'
  | 'toe-yoga'
  | 'half-kneeling-hip-ankle'
  | 'thoracic-open-book';

const VISUAL_KEY_TO_DEMO: Record<VisualAssetKey, DemoId> = {
  img_pushup: 'strict-pushup',
  img_pullup: 'strict-pullup',
  img_squat: 'bodyweight-squat',
  img_plank: 'forearm-plank',
  img_mobility: 'half-kneeling-hip-ankle',
  svg_incline_pushup: 'incline-pushup',
  svg_dead_hang: 'dead-hang',
  svg_row: 'inverted-row',
  svg_glute_bridge: 'glute-bridge',
  svg_split_squat: 'split-squat',
  svg_dead_bug: 'dead-bug',
  svg_side_plank: 'side-plank',
  svg_knee_alignment: 'spanish-tempo-hinge',
  svg_clamshell: 'side-lying-clamshell',
  svg_carrying_angle: 'carrying-angle-grip-check',
  svg_flat_feet: 'short-foot-doming',
  svg_calf_raise: 'calf-raise',
  svg_thoracic: 'thoracic-open-book',
};

const DEMO_CUES: Record<DemoId, string> = {
  'strict-pushup': 'High plank → Lower chest → Press up',
  'wall-pushup': 'Hands on wall → Lower chest → Press',
  'incline-pushup': 'Hands on bench → Lower → Press',
  'eccentric-pushup': 'High plank → Slow 4s lower → Reset',
  'scapular-pushup': 'Straight arms → Glide blades → Press tall',
  'diamond-pushup': 'Closer hands → Elbows tucked → Press',
  'strict-pullup': 'Straight hang → Pull chest to bar → Lower',
  'dead-hang': 'Firm grip → Shoulders set → Steady breath',
  'scapular-pullup': 'Straight arms → Pull blades down → Pause',
  'inverted-row': 'Body straight → Pull chest to bar → Lower',
  'negative-pullup': 'Chin above bar → Slow lower → Hang',
  'bodyweight-squat': 'Feet tripod → Sit hips back → Stand',
  'split-squat': 'Staggered stance → Drop back knee → Drive up',
  'glute-bridge': 'Feet flat → Lift hips → Hold & lower',
  'wall-sit': 'Back against wall → Knees bent → Hold steady',
  'calf-raise': 'Rise through big toe → Pause → Slow lower',
  'forearm-plank': 'Elbows under shoulders → Straight line → Breathe',
  'dead-bug': 'Low back flat → Opposite reach → Return',
  'side-plank': 'Forearm stacked → Hips lifted → Hold',
  'side-lying-clamshell': 'Heels together → Open top knee → Lower',
  'spanish-tempo-hinge': 'Single leg → Track knee over toe → Rise',
  'carrying-angle-grip-check': 'Natural elbow angle → Smooth bend → Extend',
  'band-external-rotation': 'Elbow tucked → Rotate forearm out → Return',
  'short-foot-doming': 'Toes relaxed → Lift arch gently → Hold 5s',
  'toe-yoga': 'Big toe up → Switch → Smaller toes up',
  'half-kneeling-hip-ankle': 'Tall posture → Glide knee forward → Return',
  'thoracic-open-book': 'Knees stacked → Trace arm arc → Return',
};

const EXERCISE_ID_TO_DEMO: Record<string, DemoId> = {
  'knee-pushup': 'strict-pushup',
  'wide-pushup': 'strict-pushup',
  'pause-pushup': 'eccentric-pushup',
  'pike-pushup': 'strict-pushup',
  'decline-pushup': 'incline-pushup',
  'band-assisted-pullup': 'strict-pullup',
  'chin-up': 'strict-pullup',
  'top-hold-pullup': 'negative-pullup',
  'doorway-towel-row': 'inverted-row',
  'reverse-lunge': 'split-squat',
  'glute-bridge-march': 'glute-bridge',
  'single-leg-glute-bridge': 'glute-bridge',
  'squat-pulse': 'bodyweight-squat',
  'bird-dog': 'dead-bug',
  'superman-hold': 'glute-bridge',
  'bear-crawl-hold': 'forearm-plank',
  'standing-march': 'spanish-tempo-hinge',
};

const VALID_DEMO_IDS = new Set<string>(Object.keys(DEMO_CUES));

// Consistent palette tokens across every exercise and goal
const ACCENT = 'var(--kc-accent-stroke)';
const ACCENT_SOFT = 'var(--kc-accent-stroke-soft)';
const JOINT_FILL = 'var(--kc-joint-fill)';

function FloorLine({ y = 166 }: { y?: number }) {
  return (
    <line
      x1="24"
      y1={y}
      x2="296"
      y2={y}
      stroke="currentColor"
      strokeOpacity="0.18"
      strokeWidth="2.5"
      strokeLinecap="round"
    />
  );
}

function Joint({ cx, cy, accent = false }: { cx: number; cy: number; accent?: boolean }) {
  return (
    <circle
      cx={cx}
      cy={cy}
      r="4.2"
      fill={JOINT_FILL}
      stroke={accent ? ACCENT : 'currentColor'}
      strokeWidth="2.2"
    />
  );
}

function Head({ cx, cy, r = 11.5 }: { cx: number; cy: number; r?: number }) {
  return (
    <circle
      cx={cx}
      cy={cy}
      r={r}
      fill="currentColor"
      fillOpacity="0.16"
      stroke="currentColor"
      strokeWidth="2.6"
    />
  );
}

function Limb({
  x1,
  y1,
  x2,
  y2,
  w = 10,
  accent = false,
}: {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  w?: number;
  accent?: boolean;
}) {
  return (
    <line
      x1={x1}
      y1={y1}
      x2={x2}
      y2={y2}
      stroke={accent ? ACCENT : 'currentColor'}
      strokeWidth={w}
      strokeLinecap="round"
    />
  );
}

const DemoScene: React.FC<{ demoId: DemoId; anim: boolean }> = ({ demoId, anim }) => {
  const c = (cls: string) => (anim ? cls : '');

  switch (demoId) {
    case 'strict-pushup':
    case 'eccentric-pushup':
    case 'diamond-pushup': {
      const cls = demoId === 'eccentric-pushup' ? c('ex-slow-lower') : c('ex-press-down');
      const handX = demoId === 'diamond-pushup' ? 216 : 226;
      return (
        <svg viewBox="0 0 320 200" className="w-full h-full text-slate-700 dark:text-slate-300">
          <FloorLine y={162} />
          {/* Fixed hands & feet anchors */}
          <Limb x1={handX} y1={159} x2={handX + 14} y2={159} w={7} accent />
          <Limb x1={62} y1={158} x2={76} y2={158} w={7} />
          {/* Moving body assembly */}
          <g className={cls}>
            <line
              x1="68"
              y1="154"
              x2="218"
              y2="108"
              stroke="currentColor"
              strokeWidth="12"
              strokeLinecap="round"
            />
            <line
              x1="142"
              y1="131"
              x2="216"
              y2="108"
              stroke={ACCENT}
              strokeWidth="14"
              strokeLinecap="round"
            />
            <Limb x1={218} y1={108} x2={handX} y2={152} w={9.5} accent />
            <Head cx={242} cy={97} r={11} />
            <Joint cx={218} cy={108} accent />
            <Joint cx={142} cy={131} />
            <Joint cx={68} cy={154} />
          </g>
        </svg>
      );
    }

    case 'wall-pushup':
      return (
        <svg viewBox="0 0 320 200" className="w-full h-full text-slate-700 dark:text-slate-300">
          <FloorLine y={166} />
          {/* Flat vertical wall prop */}
          <rect
            x="246"
            y="24"
            width="18"
            height="142"
            rx="4"
            fill="currentColor"
            fillOpacity="0.1"
            stroke="currentColor"
            strokeOpacity="0.45"
            strokeWidth="2.4"
          />
          <Limb x1={144} y1={160} x2={160} y2={160} w={7} />
          <g className={c('ex-press-down')}>
            {/* Slight forward lean body line */}
            <Limb x1={148} y1={156} x2={194} y2={76} w={12} />
            <Limb x1={174} y1={112} x2={194} y2={76} w={14} accent />
            {/* Arms reaching forward to flat wall at chest height */}
            <Limb x1={194} y1={76} x2={244} y2={78} w={9.5} accent />
            <Head cx={204} cy={56} r={11} />
            <Joint cx={194} cy={76} accent />
            <Joint cx={174} cy={112} />
            <Joint cx={148} cy={156} />
          </g>
        </svg>
      );

    case 'incline-pushup':
      return (
        <svg viewBox="0 0 320 200" className="w-full h-full text-slate-700 dark:text-slate-300">
          <FloorLine y={166} />
          {/* Sturdy bench prop */}
          <rect
            x="220"
            y="112"
            width="58"
            height="54"
            rx="8"
            fill="currentColor"
            fillOpacity="0.1"
            stroke="currentColor"
            strokeOpacity="0.45"
            strokeWidth="2.4"
          />
          <g className={c('ex-press-down')}>
            <Limb x1={66} y1={160} x2={214} y2={76} w={12} />
            <Limb x1={146} y1={115} x2={214} y2={76} w={14} accent />
            <Limb x1={214} y1={76} x2={236} y2={111} w={9.5} accent />
            <Head cx={234} cy={61} r={11} />
            <Joint cx={214} cy={76} accent />
            <Joint cx={146} cy={115} />
          </g>
        </svg>
      );

    case 'scapular-pushup':
      return (
        <svg viewBox="0 0 320 200" className="w-full h-full text-slate-700 dark:text-slate-300">
          <FloorLine y={162} />
          {/* Arms stay straight and anchored */}
          <Limb x1={224} y1={108} x2={224} y2={159} w={9.5} accent />
          <Limb x1={68} y1={154} x2={150} y2={129} w={12} />
          <g className={c('ex-scap-glide')}>
            <circle cx="212" cy="108" r="18" fill={ACCENT_SOFT} />
            <Limb x1={146} y1={130} x2={222} y2={106} w={14} accent />
            <Head cx={244} cy={95} r={11} />
            <Joint cx={222} cy={106} accent />
          </g>
        </svg>
      );

    case 'strict-pullup':
    case 'negative-pullup': {
      const cls = demoId === 'negative-pullup' ? c('ex-negative-pull') : c('ex-pull-up');
      return (
        <svg viewBox="0 0 320 200" className="w-full h-full text-slate-700 dark:text-slate-300">
          {/* Overhead pull-up bar */}
          <line x1="78" y1="30" x2="242" y2="30" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
          <line x1="160" y1="10" x2="160" y2="30" stroke="currentColor" strokeOpacity="0.3" strokeWidth="4" />
          <circle cx="128" cy="30" r="5" fill={ACCENT} />
          <circle cx="192" cy="30" r="5" fill={ACCENT} />
          {/* Moving athlete body */}
          <g className={cls}>
            <Limb x1={128} y1={34} x2={140} y2={88} w={9} accent />
            <Limb x1={192} y1={34} x2={180} y2={88} w={9} accent />
            <rect
              x="140"
              y="84"
              width="40"
              height="52"
              rx="13"
              fill={ACCENT_SOFT}
              stroke={ACCENT}
              strokeWidth="2.8"
            />
            <Head cx={160} cy={66} r={11.5} />
            <Limb x1={150} y1={134} x2={146} y2={176} w={10} />
            <Limb x1={170} y1={134} x2={174} y2={176} w={10} />
            <Joint cx={140} cy={88} accent />
            <Joint cx={180} cy={88} accent />
          </g>
        </svg>
      );
    }

    case 'dead-hang':
    case 'scapular-pullup': {
      const cls = demoId === 'scapular-pullup' ? c('ex-scap-glide') : c('ex-hang-breath');
      return (
        <svg viewBox="0 0 320 200" className="w-full h-full text-slate-700 dark:text-slate-300">
          <line x1="78" y1="26" x2="242" y2="26" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
          <Limb x1={130} y1={28} x2={140} y2={82} w={9} accent />
          <Limb x1={190} y1={28} x2={180} y2={82} w={9} accent />
          <g className={cls}>
            <circle cx="160" cy="78" r="22" fill={ACCENT_SOFT} className={c('ex-pulse-ring')} />
            <rect
              x="140"
              y="78"
              width="40"
              height="56"
              rx="13"
              fill="currentColor"
              fillOpacity="0.14"
              stroke="currentColor"
              strokeWidth="2.6"
            />
            <Head cx={160} cy={60} r={11.5} />
            <Limb x1={150} y1={134} x2={148} y2={178} w={10} />
            <Limb x1={170} y1={134} x2={172} y2={178} w={10} />
            <Joint cx={140} cy={82} accent />
            <Joint cx={180} cy={82} accent />
          </g>
        </svg>
      );
    }

    case 'inverted-row':
      return (
        <svg viewBox="0 0 320 200" className="w-full h-full text-slate-700 dark:text-slate-300">
          <FloorLine y={168} />
          {/* Low bar upright */}
          <line x1="186" y1="74" x2="186" y2="168" stroke="currentColor" strokeOpacity="0.35" strokeWidth="5" strokeLinecap="round" />
          <circle cx="186" cy="76" r="6" fill={ACCENT} />
          {/* Anchored heels */}
          <Joint cx={72} cy={162} />
          <g className={c('ex-row-pull')}>
            <Limb x1={72} y1={162} x2={198} y2={118} w={12} />
            <Limb x1={138} y1={139} x2={198} y2={118} w={14} accent />
            <Limb x1={194} y1={118} x2={186} y2={78} w={9.5} accent />
            <Head cx={220} cy={106} r={11} />
            <Joint cx={196} cy={118} accent />
          </g>
        </svg>
      );

    case 'bodyweight-squat':
      return (
        <svg viewBox="0 0 320 200" className="w-full h-full text-slate-700 dark:text-slate-300">
          <FloorLine y={168} />
          {/* Fixed feet & lower shins */}
          <Limb x1={142} y1={164} x2={166} y2={164} w={8} />
          <Limb x1={154} y1={162} x2={170} y2={122} w={10} />
          {/* Squatting upper body assembly */}
          <g className={c('ex-squat-down')}>
            <Limb x1={138} y1={108} x2={170} y2={122} w={11} accent />
            <Limb x1={138} y1={108} x2={160} y2={62} w={14} accent />
            <Limb x1={158} y1={72} x2={196} y2={78} w={8.5} />
            <Head cx={166} cy={42} r={11.5} />
            <Joint cx={138} cy={108} accent />
            <Joint cx={170} cy={122} accent />
          </g>
        </svg>
      );

    case 'split-squat':
      return (
        <svg viewBox="0 0 320 200" className="w-full h-full text-slate-700 dark:text-slate-300">
          <FloorLine y={168} />
          <Limb x1={186} y1={164} x2={212} y2={164} w={8} accent />
          <Limb x1={96} y1={164} x2={116} y2={164} w={8} />
          <g className={c('ex-squat-down')}>
            <Limb x1={154} y1={102} x2={196} y2={112} w={11} accent />
            <Limb x1={196} y1={112} x2={198} y2={140} w={10} accent />
            <Limb x1={154} y1={102} x2={126} y2={132} w={10.5} />
            <Limb x1={126} y1={132} x2={106} y2={146} w={9.5} />
            <Limb x1={154} y1={102} x2={158} y2={58} w={14} />
            <Head cx={162} cy={38} r={11.5} />
            <Joint cx={154} cy={102} accent />
            <Joint cx={196} cy={112} accent />
          </g>
        </svg>
      );

    case 'wall-sit':
      return (
        <svg viewBox="0 0 320 200" className="w-full h-full text-slate-700 dark:text-slate-300">
          <FloorLine y={168} />
          {/* Wall */}
          <line x1="108" y1="30" x2="108" y2="168" stroke="currentColor" strokeOpacity="0.35" strokeWidth="6" strokeLinecap="round" />
          <g className={c('ex-isometric')}>
            <circle cx="152" cy="116" r="24" fill={ACCENT_SOFT} className={c('ex-pulse-ring')} />
            <Limb x1={124} y1={66} x2={124} y2={118} w={14} />
            <Head cx={126} cy={46} r={11.5} />
            <Limb x1={124} y1={118} x2={182} y2={118} w={12} accent />
            <Limb x1={182} y1={118} x2={182} y2={164} w={11} accent />
            <Limb x1={178} y1={164} x2={202} y2={164} w={8} />
            <Joint cx={124} cy={118} accent />
            <Joint cx={182} cy={118} accent />
          </g>
        </svg>
      );

    case 'glute-bridge':
      return (
        <svg viewBox="0 0 320 200" className="w-full h-full text-slate-700 dark:text-slate-300">
          <FloorLine y={162} />
          <Head cx={74} cy={146} r={11} />
          <Limb x1={88} y1={154} x2={110} y2={154} w={12} />
          <Limb x1={212} y1={158} x2={236} y2={158} w={8} />
          <g className={c('ex-bridge-lift')}>
            <Limb x1={96} y1={150} x2={170} y2={128} w={14} accent />
            <Limb x1={170} y1={128} x2={216} y2={150} w={11} accent />
            <Joint cx={170} cy={128} accent />
          </g>
          <Limb x1={214} y1={134} x2={220} y2={158} w={10.5} />
        </svg>
      );

    case 'calf-raise':
      return (
        <svg viewBox="0 0 320 200" className="w-full h-full text-slate-700 dark:text-slate-300">
          <FloorLine y={168} />
          <g className={c('ex-calf-rise')}>
            <Limb x1={152} y1={116} x2={152} y2={160} w={11} accent />
            <Limb x1={168} y1={116} x2={168} y2={160} w={11} accent />
            <Limb x1={152} y1={72} x2={152} y2={116} w={13} />
            <Limb x1={168} y1={72} x2={168} y2={116} w={13} />
            <rect x="142" y="54" width="36" height="44" rx="12" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="2.4" />
            <Head cx={160} cy={36} r={11} />
            <Joint cx={152} cy={156} accent />
            <Joint cx={168} cy={156} accent />
          </g>
          {/* Ball-of-foot contact indicators */}
          <circle cx="152" cy="166" r="4" fill={ACCENT} />
          <circle cx="168" cy="166" r="4" fill={ACCENT} />
        </svg>
      );

    case 'forearm-plank':
      return (
        <svg viewBox="0 0 320 200" className="w-full h-full text-slate-700 dark:text-slate-300">
          <FloorLine y={156} />
          <g className={c('ex-isometric')}>
            <circle cx="152" cy="126" r="24" fill={ACCENT_SOFT} className={c('ex-pulse-ring')} />
            <Limb x1={62} y1={146} x2={224} y2={118} w={13} />
            <Limb x1={126} y1={134} x2={196} y2={122} w={15} accent />
            <Limb x1={222} y1={118} x2={222} y2={148} w={9.5} accent />
            <Limb x1={222} y1={148} x2={248} y2={148} w={9} accent />
            <Head cx={248} cy={106} r={11} />
            <Joint cx={222} cy={118} accent />
            <Joint cx={152} cy={130} accent />
          </g>
        </svg>
      );

    case 'dead-bug':
      return (
        <svg viewBox="0 0 320 200" className="w-full h-full text-slate-700 dark:text-slate-300">
          <FloorLine y={160} />
          <Head cx={88} cy={142} r={11} />
          <Limb x1={104} y1={149} x2={176} y2={149} w={14} />
          <g style={{ transformOrigin: '112px 144px' }} className={c('ex-deadbug-arm')}>
            <Limb x1={112} y1={144} x2={112} y2={88} w={9} accent />
            <Joint cx={112} cy={144} accent />
          </g>
          <g style={{ transformOrigin: '176px 144px' }} className={c('ex-deadbug-leg')}>
            <Limb x1={176} y1={144} x2={176} y2={106} w={11} accent />
            <Limb x1={176} y1={106} x2={222} y2={106} w={10} accent />
            <Joint cx={176} cy={144} accent />
          </g>
        </svg>
      );

    case 'side-plank':
      return (
        <svg viewBox="0 0 320 200" className="w-full h-full text-slate-700 dark:text-slate-300">
          <FloorLine y={160} />
          <g className={c('ex-isometric')}>
            <circle cx="154" cy="126" r="24" fill={ACCENT_SOFT} className={c('ex-pulse-ring')} />
            <Limb x1={74} y1={154} x2={216} y2={104} w={13} />
            <Limb x1={124} y1={136} x2={182} y2={116} w={15} accent />
            <Limb x1={214} y1={108} x2={214} y2={152} w={9.5} accent />
            <Head cx={236} cy={92} r={11} />
            <Joint cx={214} cy={106} accent />
            <Joint cx={154} cy={126} accent />
          </g>
        </svg>
      );

    case 'side-lying-clamshell':
      return (
        <svg viewBox="0 0 320 200" className="w-full h-full text-slate-700 dark:text-slate-300">
          <FloorLine y={164} />
          <Head cx={78} cy={140} r={11} />
          <Limb x1={96} y1={146} x2={162} y2={146} w={14} />
          {/* Bottom stationary bent leg */}
          <Limb x1={162} y1={146} x2={216} y2={152} w={10.5} />
          <Limb x1={216} y1={152} x2={198} y2={158} w={9.5} />
          {/* Top lifting knee assembly */}
          <g style={{ transformOrigin: '162px 146px' }} className={c('ex-clam-open')}>
            <Limb x1={162} y1={146} x2={218} y2={122} w={11.5} accent />
            <Limb x1={218} y1={122} x2={198} y2={154} w={10} accent />
            <Joint cx={162} cy={146} accent />
            <Joint cx={218} cy={122} accent />
          </g>
        </svg>
      );

    case 'spanish-tempo-hinge':
      return (
        <svg viewBox="0 0 320 200" className="w-full h-full text-slate-700 dark:text-slate-300">
          <FloorLine y={168} />
          {/* Neutral alignment guideline */}
          <line x1="152" y1="30" x2="152" y2="168" stroke={ACCENT} strokeOpacity="0.45" strokeWidth="1.8" strokeDasharray="4 4" />
          <Limb x1={152} y1={120} x2={152} y2={164} w={10.5} accent />
          <g className={c('ex-knee-dip')}>
            <Limb x1={152} y1={72} x2={152} y2={120} w={11} accent />
            <Limb x1={174} y1={96} x2={186} y2={128} w={9} />
            <rect x="136" y="48" width="44" height="44" rx="12" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="2.4" />
            <Head cx={158} cy={30} r={10.5} />
            <Joint cx={152} cy={120} accent />
          </g>
        </svg>
      );

    case 'carrying-angle-grip-check':
      return (
        <svg viewBox="0 0 320 200" className="w-full h-full text-slate-700 dark:text-slate-300">
          {/* Torso & head */}
          <Head cx={160} cy={36} r={13} />
          <rect
            x="130"
            y="56"
            width="60"
            height="86"
            rx="16"
            fill="currentColor"
            fillOpacity="0.14"
            stroke="currentColor"
            strokeWidth="2.6"
          />
          {/* Left upper arm + natural carrying angle forearm motion */}
          <Limb x1={130} y1={68} x2={112} y2={114} w={10.5} />
          <line x1="112" y1="114" x2="96" y2="164" stroke={ACCENT} strokeOpacity="0.4" strokeWidth="1.8" strokeDasharray="3 4" />
          <g style={{ transformOrigin: '112px 114px' }} className={c('ex-forearm-curl')}>
            <Limb x1={112} y1={114} x2={86} y2={160} w={9.5} accent />
          </g>
          {/* Right symmetric arm */}
          <Limb x1={190} y1={68} x2={208} y2={114} w={10.5} />
          <line x1="208" y1="114" x2="224" y2="164" stroke={ACCENT} strokeOpacity="0.4" strokeWidth="1.8" strokeDasharray="3 4" />
          <g style={{ transformOrigin: '208px 114px' }} className={c('ex-forearm-curl')}>
            <Limb x1={208} y1={114} x2={234} y2={160} w={9.5} accent />
          </g>
          <Joint cx={112} cy={114} accent />
          <Joint cx={208} cy={114} accent />
        </svg>
      );

    case 'band-external-rotation':
      return (
        <svg viewBox="0 0 320 200" className="w-full h-full text-slate-700 dark:text-slate-300">
          <Head cx={154} cy={38} r={12.5} />
          <rect
            x="128"
            y="58"
            width="52"
            height="92"
            rx="14"
            fill="currentColor"
            fillOpacity="0.14"
            stroke="currentColor"
            strokeWidth="2.6"
          />
          {/* Anchored upper arm */}
          <Limb x1={180} y1={72} x2={188} y2={120} w={10} />
          {/* Band guide line */}
          <line x1="86" y1="118" x2="188" y2="120" stroke={ACCENT} strokeOpacity="0.4" strokeWidth="2.5" strokeDasharray="5 4" />
          {/* Externally rotating forearm */}
          <g style={{ transformOrigin: '188px 120px' }} className={c('ex-ext-rot')}>
            <Limb x1={188} y1={120} x2={242} y2={120} w={9.5} accent />
            <circle cx="244" cy="120" r="5" fill={ACCENT} />
          </g>
          <Joint cx={188} cy={120} accent />
        </svg>
      );

    case 'short-foot-doming':
      return (
        <svg viewBox="0 0 320 200" className="w-full h-full text-slate-700 dark:text-slate-300">
          <FloorLine y={156} />
          {/* Lower leg ankle entry */}
          <Limb x1={96} y1={52} x2={96} y2={116} w={20} />
          {/* Top dorsal profile of foot */}
          <path
            d="M 74 150 C 70 120 88 98 118 106 L 176 122 C 206 130 232 136 244 150"
            fill={ACCENT_SOFT}
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
          />
          {/* Animated medial arch lift */}
          <path
            d="M 74 150 Q 158 142 238 150"
            fill="none"
            stroke={ACCENT}
            strokeWidth="4.5"
            strokeLinecap="round"
            className={c('ex-arch-dome')}
          />
          {/* Tripod contact points */}
          <circle cx="88" cy="154" r="5" fill={ACCENT} />
          <circle cx="222" cy="154" r="5" fill={ACCENT} />
        </svg>
      );

    case 'toe-yoga':
      return (
        <svg viewBox="0 0 320 200" className="w-full h-full text-slate-700 dark:text-slate-300">
          <FloorLine y={156} />
          {/* Midfoot block */}
          <path
            d="M 64 152 C 62 114 96 100 132 108 L 194 128 L 194 152 Z"
            fill="currentColor"
            fillOpacity="0.14"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinejoin="round"
          />
          {/* Big toe lifting */}
          <g style={{ transformOrigin: '194px 146px' }} className={c('ex-big-toe')}>
            <Limb x1={194} y1={146} x2={246} y2={146} w={13} accent />
          </g>
          {/* Smaller toes lifting alternately */}
          <g style={{ transformOrigin: '192px 136px' }} className={c('ex-small-toes')}>
            <Limb x1={192} y1={136} x2={236} y2={136} w={7.5} />
          </g>
          <Joint cx={194} cy={146} accent />
        </svg>
      );

    case 'half-kneeling-hip-ankle':
      return (
        <svg viewBox="0 0 320 200" className="w-full h-full text-slate-700 dark:text-slate-300">
          <FloorLine y={168} />
          {/* Back knee resting on floor */}
          <Limb x1={82} y1={164} x2={126} y2={164} w={10} />
          {/* Front foot grounded */}
          <Limb x1={194} y1={164} x2={218} y2={164} w={8} accent />
          <g className={c('ex-lunge-rock')}>
            <Limb x1={126} y1={164} x2={132} y2={114} w={11} />
            <Limb x1={132} y1={114} x2={198} y2={118} w={11} accent />
            <Limb x1={198} y1={118} x2={204} y2={162} w={10.5} accent />
            <Limb x1={132} y1={114} x2={134} y2={62} w={14} />
            <Head cx={136} cy={42} r={11.5} />
            <Joint cx={132} cy={114} accent />
            <Joint cx={198} cy={118} accent />
          </g>
        </svg>
      );

    case 'thoracic-open-book':
      return (
        <svg viewBox="0 0 320 200" className="w-full h-full text-slate-700 dark:text-slate-300">
          <FloorLine y={164} />
          <Head cx={88} cy={142} r={11} />
          {/* Stacked bent knees & lower torso */}
          <Limb x1={104} y1={148} x2={176} y2={148} w={13} />
          <Limb x1={176} y1={148} x2={218} y2={118} w={11} />
          <Limb x1={218} y1={118} x2={202} y2={156} w={10} />
          {/* Arc track guideline */}
          <path
            d="M 192 142 A 64 64 0 0 0 74 114"
            fill="none"
            stroke={ACCENT}
            strokeOpacity="0.3"
            strokeWidth="2"
            strokeDasharray="4 4"
          />
          {/* Rotating top arm */}
          <g style={{ transformOrigin: '132px 142px' }} className={c('ex-open-book')}>
            <Limb x1={132} y1={142} x2={198} y2={142} w={9.5} accent />
            <circle cx="200" cy="142" r="5" fill={ACCENT} />
          </g>
          <Joint cx={132} cy={142} accent />
        </svg>
      );
  }
};

export const ExerciseVisual: React.FC<ExerciseVisualProps> = React.memo(
  ({
    visualKey,
    exerciseId,
    alt,
    className = '',
    aspectClass = 'aspect-[16/10]',
    animate = true,
    paused = false,
    showCue = false,
    fallbackText,
  }) => {
    const resolvedDemoId: DemoId | null =
      exerciseId && VALID_DEMO_IDS.has(exerciseId)
        ? (exerciseId as DemoId)
        : exerciseId && EXERCISE_ID_TO_DEMO[exerciseId]
          ? EXERCISE_ID_TO_DEMO[exerciseId]
          : VISUAL_KEY_TO_DEMO[visualKey] || null;

    if (!resolvedDemoId) {
      return (
        <div
          className={`relative flex flex-col items-center justify-center text-center px-4 py-3 overflow-hidden rounded-xl bg-[var(--kc-surface-muted)] border border-[var(--kc-border)] ${aspectClass} ${className}`}
          role="img"
          aria-label={alt}
        >
          <p className="text-xs font-semibold text-[var(--kc-ink)]">
            {alt}
          </p>
          <p className="mt-1 text-[11px] text-[var(--kc-ink-muted)] leading-relaxed max-w-[240px]">
            {fallbackText || 'Follow the numbered steps below with slow, controlled form.'}
          </p>
        </div>
      );
    }

    return (
      <div
        className={`relative flex flex-col overflow-hidden rounded-xl bg-[var(--kc-surface-muted)] border border-[var(--kc-border)] text-[var(--kc-ink)] ${aspectClass} ${
          paused ? 'ex-demo-paused' : ''
        } ${className}`}
        role="img"
        aria-label={alt}
      >
        <div className="flex-1 min-h-0 flex items-center justify-center p-2 sm:p-3">
          <DemoScene demoId={resolvedDemoId} anim={animate} />
        </div>
        {showCue && (
          <p className="px-3 pb-2 text-center text-[11px] font-medium text-[var(--kc-ink-muted)] truncate shrink-0">
            {DEMO_CUES[resolvedDemoId]}
          </p>
        )}
      </div>
    );
  },
);
ExerciseVisual.displayName = 'ExerciseVisual';
