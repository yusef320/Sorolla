import {
  AudioLines,
  Box,
  Feather,
  GalleryHorizontal,
  LayoutTemplate,
  PanelsTopLeft,
  Scissors,
  Smartphone,
  Sunrise,
  SwatchBook,
  Type,
  type LucideIcon,
} from 'lucide-react'
import type { Design } from './model'
import { polishPrompt } from './unslop'

type Prompt = [icon: LucideIcon, label: string, draft: string]

function prompts(design: Design, editingVideo: boolean, follow: boolean): Prompt[] {
  if (design.kind === 'video') {
    return editingVideo
      ? [
          [
            Scissors,
            'Trim the opening',
            'Trim the first half second of this clip. Keep the picture and sound in sync.',
          ],
          [
            Type,
            'Add an opening title',
            'Show the project name as a title for the first two seconds. Keep the subject in view.',
          ],
          [
            AudioLines,
            'Lower the original audio',
            'Lower the original audio to half volume. Keep the picture and timing unchanged.',
          ],
        ]
      : [
          [
            Type,
            'Animate a title',
            'Make a six-second video. Reveal “Blue Hour” one letter at a time above its reflection in the sea.',
          ],
          [
            Box,
            'Spin a cube in 3D',
            'Make a six-second loop of a glass cube turning above a blue floor. Let its shadow follow one full rotation.',
          ],
          [
            Sunrise,
            'Create a paper sunrise',
            'Make an eight-second video of a sun rising behind cut-paper hills as three birds cross the sky.',
          ],
        ]
  }
  if (design.frames.every((f) => /<body[^>]*>\s*<\/body>/i.test(f.html))) {
    return [
      [
        PanelsTopLeft,
        'Design a bakery homepage',
        'Design a bakery homepage with a morning menu, opening hours and a button to order ahead.',
      ],
      [
        Smartphone,
        'Sketch a habit tracker',
        'Design a habit tracker for iPhone. Show today’s habits and a week of progress, with a way to mark each habit done.',
      ],
      [
        GalleryHorizontal,
        'Make a jazz poster',
        'Create a poster for a summer jazz concert. Pair bold lettering with a single illustrated saxophone.',
      ],
    ]
  }
  const layout: Prompt =
    design.kind === 'slides'
      ? [
          LayoutTemplate,
          'Align slide titles',
          'Align titles, text columns and footers across slides with similar layouts. Keep the wording and artwork intact.',
        ]
      : [LayoutTemplate, 'Polish layout and type', polishPrompt]
  const palette = follow ? 'the design system’s palette' : 'the existing palette'
  return [
    layout,
    [
      Feather,
      'Tighten the copy',
      'Shorten the copy and cut repetition. Keep the original language, tone, names and facts.',
    ],
    [
      SwatchBook,
      'Balance the colors',
      `Use ${palette} to make similar elements consistent and improve text contrast. Preserve artwork and chart colors.`,
    ],
  ]
}

export function ChatSuggestions({
  design,
  editingVideo,
  follow,
  choose,
}: {
  design: Design
  editingVideo: boolean
  follow: boolean
  choose: (prompt: string) => void
}) {
  return <PromptList items={prompts(design, editingVideo, follow)} choose={choose} />
}

export function SystemSuggestions({ empty, choose }: { empty: boolean; choose: (draft: string) => void }) {
  const items: Prompt[] = empty
    ? [
        [
          SwatchBook,
          'Start with coastal colors',
          'Create a palette with warm ivory surfaces, sea blue accents and deep navy text. Include accessible color pairs for buttons and links.',
        ],
        [
          Type,
          'Pair two typefaces',
          'Pair a characterful serif for titles with a clear sans serif for everyday text. Show sizes and line spacing for headings, body text and labels.',
        ],
        [
          PanelsTopLeft,
          'Design a button set',
          'Design primary and secondary buttons with clear hover, focus and disabled states. Show the spacing and colors for each one.',
        ],
      ]
    : [
        [
          SwatchBook,
          'Check color contrast',
          'Review text, buttons and links for low contrast. Suggest small color changes that keep the current palette recognizable.',
        ],
        [
          Type,
          'Refine the type scale',
          'Review the current type scale. Keep the existing fonts and make headings, body text and captions easier to distinguish.',
        ],
        [
          PanelsTopLeft,
          'Unify button styles',
          'Review the current buttons and align their padding, corner radius and interaction states. Keep the existing visual style.',
        ],
      ]
  return <PromptList items={items} choose={choose} />
}

function PromptList({ items, choose }: { items: Prompt[]; choose: (draft: string) => void }) {
  return (
    <div className="cp-suggestions" role="group" aria-label="Suggested prompts">
      {items.map(([Icon, label, draft]) => (
        <button key={label} type="button" aria-description={draft} onClick={() => choose(draft)}>
          <Icon aria-hidden="true" />
          {label}
        </button>
      ))}
    </div>
  )
}
