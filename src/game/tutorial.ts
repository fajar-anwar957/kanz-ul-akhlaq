/**
 * First-time guided tutorial at home.
 * Runs once ever (first start only). Replay from Settings clears the flag.
 */
import type { HeroId } from '../types/data'
import { isTutorialDone, setTutorialDone } from './childProgress'

export type TutorialStepId =
  | 'move'
  | 'look'
  | 'door'
  | 'sit'
  | 'talk'
  | 'choice'
  | 'map'

export interface TutorialStep {
  id: TutorialStepId
  title: string
  guide: string
  instruction: string
  hintKind: 'move' | 'look' | 'door' | 'sit' | 'talk' | 'choice' | 'map'
}

const STEPS: TutorialStep[] = [
  {
    id: 'move',
    title: 'Move around',
    guide: 'Assalam o Alaikum! Let’s learn to move.',
    instruction: 'Walk with the joystick or WASD — about three steps.',
    hintKind: 'move',
  },
  {
    id: 'look',
    title: 'Look around',
    guide: 'Great! Now look around the room.',
    instruction: 'Use the Look buttons, or drag the screen, to turn and see what is in front of you. Press View to change the camera.',
    hintKind: 'look',
  },
  {
    id: 'door',
    title: 'Open a door',
    guide: 'Doors can take you to other rooms.',
    instruction: 'Walk to a living-room doorway and press Open (E).',
    hintKind: 'door',
  },
  {
    id: 'sit',
    title: 'Sit down',
    guide: 'Dada Jan loves company on the sofa.',
    instruction: 'Sit on the sofa next to Dada Jan.',
    hintKind: 'sit',
  },
  {
    id: 'talk',
    title: 'Talk',
    guide: 'Friends say hello.',
    instruction: 'Talk to Dada Jan — say Assalam o Alaikum.',
    hintKind: 'talk',
  },
  {
    id: 'choice',
    title: 'Make a choice',
    guide: 'Sometimes you choose what to say.',
    instruction: 'Pick the kind answer.',
    hintKind: 'choice',
  },
  {
    id: 'map',
    title: 'Our city map',
    guide: 'This map shows every place in our city.',
    instruction: 'Open the map and find the yellow arrow.',
    hintKind: 'map',
  },
]

export interface TutorialDeps {
  showPanel: (html: string) => void
  hidePanel: () => void
  showHint: (text: string) => void
  showChoices: (
    prompt: string,
    choices: { id: string; label: string; correct: boolean; stars: number; response: string; sound: string }[],
  ) => void
  hideChoices: () => void
  showDialogue: (speaker: string, text: string) => void
  hideDialogue: () => void
  openMap: () => void
  onComplete: () => void
  getWalkedDistance: () => number
  getLookDelta: () => number
  didOpenDoor: () => boolean
  didSit: () => boolean
  didTalk: () => boolean
  consumeChoice: () => string | null
  didOpenMap: () => boolean
}

export interface TutorialController {
  start(hero: HeroId): void
  skip(): void
  update(dt: number): void
  isActive(): boolean
  currentStep(): TutorialStep | null
  notify(event: 'open' | 'sit' | 'talk' | 'map' | 'look' | 'move'): void
  dispose(): void
}

export function createTutorial(deps: TutorialDeps): TutorialController {
  let active = false
  let index = 0
  let walkStart = 0
  let lookStart = 0
  let talkShown = false
  const flags = { open: false, sit: false, talk: false, map: false }

  function step(): TutorialStep | null {
    return STEPS[index] ?? null
  }

  function render(): void {
    const s = step()
    if (!s) return
    deps.showPanel(`
      <div class="tutorial-panel">
        <p class="tutorial-guide">${s.guide}</p>
        <p class="tutorial-instruction">${s.instruction}</p>
        <div class="tutorial-progress">${index + 1} / ${STEPS.length}</div>
        <button type="button" class="btn btn-ghost" id="btn-tutorial-skip">Skip tutorial</button>
      </div>
    `)
    deps.showHint(s.instruction)
  }

  function advance(): void {
    index++
    talkShown = false
    if (index >= STEPS.length) {
      finish(true)
      return
    }
    const s = step()
    if (s?.id === 'move') walkStart = deps.getWalkedDistance()
    if (s?.id === 'look') lookStart = deps.getLookDelta()
    if (s?.id === 'choice') {
      deps.showChoices('Dada Jan asks: How are you today?', [
        {
          id: 'kind',
          label: 'Alhamdulillah — happy to see you!',
          correct: true,
          stars: 1,
          response: '',
          sound: 'correct',
        },
        {
          id: 'rude',
          label: 'Busy. Leave me alone.',
          correct: false,
          stars: 0,
          response: '',
          sound: 'wrong_soft',
        },
      ])
    }
    if (s?.id === 'talk' && !talkShown) {
      talkShown = true
      deps.showDialogue('Dada Jan', 'Wa alaikum assalam, beta! Come sit with me.')
    }
    render()
  }

  function finish(openMap: boolean): void {
    active = false
    // Once ever for every hero — first start only
    setTutorialDone('yusuf', true)
    setTutorialDone('mariyam', true)
    deps.hidePanel()
    deps.hideChoices()
    deps.hideDialogue()
    if (openMap) deps.onComplete()
  }

  function start(h: HeroId): void {
    // Already done for this hero (and finish marks both) — open map, do not re-run
    if (isTutorialDone(h)) {
      active = false
      deps.hidePanel()
      deps.onComplete()
      return
    }
    active = true
    index = 0
    flags.open = flags.sit = flags.talk = flags.map = false
    talkShown = false
    walkStart = deps.getWalkedDistance()
    lookStart = deps.getLookDelta()
    render()
  }

  function skip(): void {
    if (!active) return
    // Stay in the current room — do not open the city map
    finish(false)
  }

  function notify(event: 'open' | 'sit' | 'talk' | 'map' | 'look' | 'move'): void {
    if (!active) return
    if (event in flags) (flags as Record<string, boolean>)[event] = true
  }

  function update(_dt: number): void {
    if (!active) return
    const s = step()
    if (!s) return

    if (s.id === 'move') {
      if (deps.getWalkedDistance() - walkStart >= 3) advance()
    } else if (s.id === 'look') {
      if (deps.getLookDelta() - lookStart >= 0.85) advance()
    } else if (s.id === 'door') {
      if (flags.open || deps.didOpenDoor()) advance()
    } else if (s.id === 'sit') {
      if (flags.sit || deps.didSit()) advance()
    } else if (s.id === 'talk') {
      if (flags.talk || deps.didTalk()) {
        deps.hideDialogue()
        advance()
      }
    } else if (s.id === 'choice') {
      const c = deps.consumeChoice()
      if (c) {
        deps.hideChoices()
        if (c === 'kind') {
          deps.showDialogue('Dada Jan', 'Mashallah — that was a kind answer.')
        } else {
          deps.showDialogue('Dada Jan', 'A kinder word brings more smiles. Try that next time.')
        }
        window.setTimeout(() => {
          deps.hideDialogue()
          advance()
        }, 1600)
      }
    } else if (s.id === 'map') {
      if (flags.map || deps.didOpenMap()) {
        deps.openMap()
        finish(true)
      }
    }
  }

  function dispose(): void {
    active = false
    deps.hidePanel()
  }

  // Skip button is recreated each render — use event delegation on document
  document.addEventListener('click', (e) => {
    const t = e.target as HTMLElement
    if (t?.id === 'btn-tutorial-skip') skip()
  })

  return {
    start,
    skip,
    update,
    isActive: () => active,
    currentStep: () => step(),
    notify,
    dispose,
  }
}
