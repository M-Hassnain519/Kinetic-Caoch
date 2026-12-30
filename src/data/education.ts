import type { GoalId } from '../types/fitness';

export interface EducationSection {
  goalId: GoalId;
  title: string;
  subtitle: string;
  keyDistinction: string;
  sections: {
    heading: string;
    paragraphs: string[];
  }[];
  whatTrainingCanDo: string[];
  whatTrainingCannotDo: string[];
  whenToSeekProfessional: string[];
}

export const ALIGNMENT_EDUCATION: Record<string, EducationSection> = {
  knee_alignment: {
    goalId: 'knee_alignment',
    title: 'Knee Alignment & Functional Support',
    subtitle: 'Understanding genu valgum and lower-limb muscular control',
    keyDistinction:
      'Structural alignment refers to bone geometry and joint shape; functional control refers to how smoothly your hips, thighs, and feet manage forces while moving.',
    sections: [
      {
        heading: 'What is genu valgum?',
        paragraphs: [
          'Genu valgum (commonly called knock knees) describes an inward angling of the knees when standing with feet aligned. Mild variation is common across adults and depends heavily on femur/tibia geometry, hip width, and natural development.',
          'Dynamic valgus — when knees drift inward during squatting, landing, or stepping down — is different from static bone alignment and often reflects fatigue or reduced hip/foot control.',
        ],
      },
      {
        heading: 'Strength and functional control',
        paragraphs: [
          'Training the gluteus medius, gluteus maximus, quadriceps, and balanced tripod foot pressure helps muscles absorb load evenly during stairs, walking, and strength exercises.',
        ],
      },
    ],
    whatTrainingCanDo: [
      'Improve hip abductor and quadriceps strength around the knee joint.',
      'Build smoother dynamic knee tracking during squats, lunges, and daily stairs.',
      'Increase muscular endurance and movement confidence.',
    ],
    whatTrainingCannotDo: [
      'Structurally straighten or remodel adult bone alignment.',
      'Replace clinical assessment for pain, swelling, or ligament instability.',
      'Provide a medical diagnosis or severity score.',
    ],
    whenToSeekProfessional: [
      'Persistent sharp pain along the inner or outer knee joint.',
      'Swelling, catching, clicking with pain, or feeling like the knee gives way.',
      'Noticeable asymmetry that began suddenly or after an injury.',
    ],
  },
  carrying_angle: {
    goalId: 'carrying_angle',
    title: 'Carrying Angle Education',
    subtitle: 'Natural elbow angle variation and grip comfort during training',
    keyDistinction:
      'The carrying angle is the normal outward angle formed by the forearm relative to the upper arm when the elbow is fully straight with palms facing forward.',
    sections: [
      {
        heading: 'Why everyone’s angle differs',
        paragraphs: [
          'Carrying angle varies naturally between individuals based on the shape of the humerus and ulna bones. Typical adult angles commonly fall between roughly 5° and 15° (with natural overlap beyond those averages).',
          'Because it reflects joint bone geometry, seeing a visible outward forearm angle when standing relaxed is usually normal human anatomy rather than a flaw.',
        ],
      },
      {
        heading: 'Practical coaching for pushing & pulling',
        paragraphs: [
          'Fixed straight bars can sometimes force wrists or elbows into awkward rotation for people with a more pronounced angle. Slightly wider spacing, neutral-grip handles, gymnastic rings, or angled push-up placements often feel significantly smoother.',
        ],
      },
    ],
    whatTrainingCanDo: [
      'Help you discover grip widths and hand angles that feel comfortable.',
      'Support forearm, wrist, and shoulder rotational control around your natural range.',
      'Reduce avoidable irritation during push-ups and pull-ups.',
    ],
    whatTrainingCannotDo: [
      'Change or reduce your natural bony elbow carrying angle.',
      'Diagnose nerve compression, cubital tunnel symptoms, or joint conditions.',
    ],
    whenToSeekProfessional: [
      'Numbness or tingling running into your ring or pinky fingers.',
      'A recent sudden change in elbow angle following a fall or fracture.',
      'Ongoing inner or outer elbow pain during light everyday tasks.',
    ],
  },
  flat_feet: {
    goalId: 'flat_feet',
    title: 'Flat Feet & Foot Function',
    subtitle: 'Understanding pes planus, flexible arches, and intrinsic strength',
    keyDistinction:
      'Many people with lower arches move, run, and train comfortably with zero symptoms. Foot function matters far more than arch height alone.',
    sections: [
      {
        heading: 'What is pes planus?',
        paragraphs: [
          'Pes planus (flat feet) refers to a reduced or absent visible medial longitudinal arch when weight-bearing. Flexible flat feet show an arch when seated or rising onto the toes; rigid flat feet remain flat regardless of load.',
          'The foot is engineered as an adaptable spring supported by ligaments, calf muscles (especially the soleus and tibialis posterior), and small intrinsic muscles inside the sole.',
        ],
      },
      {
        heading: 'Building adaptable foot capacity',
        paragraphs: [
          'Short-foot drills, big-toe control, and slow controlled calf raises build muscular awareness and load tolerance across the tripod foot (heel, base of big toe, base of little toe).',
        ],
      },
    ],
    whatTrainingCanDo: [
      'Strengthen intrinsic foot and calf muscles that assist balance and push-off.',
      'Improve single-leg stability and walking/standing endurance.',
      'Develop better awareness of evenly distributed tripod foot contact.',
    ],
    whatTrainingCannotDo: [
      'Guarantee permanent structural rebuilding of a flattened arch.',
      'Substitute for podiatric or physiotherapy care for rigid or painful feet.',
    ],
    whenToSeekProfessional: [
      'Progressive arch collapse accompanied by inner-ankle swelling.',
      'Sharp morning heel pain or persistent pain limiting walking.',
      'Rigid flat feet causing discomfort during routine daily footwear use.',
    ],
  },
  mobility: {
    goalId: 'mobility',
    title: 'Mobility & Joint Function',
    subtitle: 'Separating passive flexibility, active control, and joint structure',
    keyDistinction:
      'Flexibility is how far a joint can be pulled passively; mobility is how much range you can actively control with strength and stability.',
    sections: [
      {
        heading: 'Why active mobility lasts',
        paragraphs: [
          'Brief aggressive stretching often creates temporary looseness without strength at end range. Controlled articular movements, loaded full-range strength exercises, and calm breathing teach your nervous system to trust new positions.',
        ],
      },
      {
        heading: 'Respecting anatomical limits',
        paragraphs: [
          'Not every skeleton moves into the exact same squat depth or overhead line. Stop smoothly at gentle muscular stretch tension (4–5/10) rather than forcing pinching sensations inside the joint.',
        ],
      },
    ],
    whatTrainingCanDo: [
      'Improve comfortable active range in hips, ankles, thoracic spine, and shoulders.',
      'Support smoother strength exercise mechanics with less compensation.',
      'Ease stiffness associated with prolonged sitting.',
    ],
    whatTrainingCannotDo: [
      'Force bones past individual hip socket or joint capsule shapes.',
      'Fix acute joint injuries or nerve entrapments.',
    ],
    whenToSeekProfessional: [
      'Sharp pinching or blocking sensations inside a joint when moving.',
      'Pain, numbness, or loss of motion following trauma.',
    ],
  },
};
