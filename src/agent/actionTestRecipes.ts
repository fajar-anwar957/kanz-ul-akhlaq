/**
 * Dev-only mini recipes for ?actiontest=<action>
 * Confirms each hands-on action feels good in isolation.
 */
import type { RecipeStep, SceneRecipe } from './types'

function base(
  title: string,
  place: string,
  zone: string,
  steps: RecipeStep[],
  charSpot = 'sofa',
): SceneRecipe {
  return {
    recipe_id: `actiontest_${title}`,
    title: `Action test: ${title}`,
    value: 'helping',
    place,
    summary: `Practice ${title}`,
    situation_text: `Try the ${title} action`,
    intro_text: `Walk over and try ${title}`,
    characters: [{ id: 'Ammi', spot: charSpot, animation: 'idle' }],
    scenes: [
      {
        id: 's1',
        place,
        activity_zone: zone,
        goal: `Complete ${title}`,
        narration: `This is a quick test for ${title}. Follow the hint!`,
        characters: [{ id: 'Ammi', spot: charSpot, animation: 'idle' }],
        steps,
      },
    ],
    reflection_question: 'Did that feel good?',
  }
}

export function listActionTests(): string[] {
  return [
    'pick_up',
    'put_down',
    'give_item',
    'open',
    'sit',
    'stand_up',
    'wave',
    'jump',
    'help_up',
    'wash_hands',
    'water',
    'spot_the_problem',
    'go_to',
  ]
}

export function buildActionTestRecipe(action: string): SceneRecipe | null {
  const a = action.trim().toLowerCase().replace(/-/g, '_')
  switch (a) {
    case 'pick_up':
      return base('pick_up', 'home', 'living_room_table_area', [
        { type: 'pick_up', spot: 'table', item: 'plate', points: 3, hint: 'Pick up the plate (E)' },
      ], 'table')
    case 'put_down':
    case 'put_in':
    case 'place':
      return base('put_down', 'home', 'living_room_table_area', [
        { type: 'pick_up', spot: 'table', item: 'plate', points: 2, hint: 'Pick it up first (E)' },
        { type: 'put_down', spot: 'table', item: 'plate', points: 3, hint: 'Put it down on the table (E)' },
      ], 'table')
    case 'give':
    case 'give_item':
      return base('give_item', 'home', 'living_room_sofa_area', [
        { type: 'pick_up', spot: 'table', item: 'gift', points: 2, hint: 'Pick up a gift (E)' },
        {
          type: 'give_item',
          character: 'Ammi',
          spot: 'sofa',
          item: 'gift',
          points: 4,
          hint: 'Give it to Ammi (E)',
        },
      ])
    case 'open':
      return base('open', 'home', 'home_door_area', [
        { type: 'open', spot: 'door', points: 3, hint: 'Open the door (E)' },
      ], 'door')
    case 'sit':
      return base('sit', 'home', 'living_room_sofa_area', [
        { type: 'sit', spot: 'sofa', points: 3, hint: 'Sit on the sofa (E)' },
      ])
    case 'stand_up':
    case 'stand':
      return base('stand_up', 'home', 'living_room_sofa_area', [
        { type: 'sit', spot: 'sofa', points: 1, hint: 'Sit first (E)' },
        { type: 'stand_up', spot: 'sofa', points: 3, hint: 'Stand up (E)' },
      ])
    case 'wave':
      return base('wave', 'home', 'living_room_sofa_area', [
        { type: 'wave', points: 3, hint: 'Press Q to wave' },
      ])
    case 'jump':
      return base('jump', 'home', 'living_room_sofa_area', [
        { type: 'jump', points: 3, hint: 'Press Space to jump' },
      ])
    case 'help_up':
    case 'help':
      return base('help_up', 'home', 'living_room_sofa_area', [
        {
          type: 'help_up',
          character: 'Ammi',
          spot: 'sofa',
          points: 4,
          hint: 'Help Ammi up (E)',
        },
      ])
    case 'wash_hands':
    case 'wash':
      return base(
        'wash_hands',
        'kitchen',
        'kitchen_sink_area',
        [{ type: 'wash_hands', spot: 'sink', points: 3, hint: 'Wash your hands (E)' }],
        'sink',
      )
    case 'water':
    case 'feed':
      return base(
        'water',
        'outdoor',
        'yard_water_bowl_area',
        [
          {
            type: 'pick_up',
            spot: 'water_bowl',
            item: 'water_bucket',
            points: 2,
            hint: 'Pick up the water (E)',
          },
          {
            type: 'give_item',
            character: 'Ammi',
            spot: 'coop',
            item: 'water_bucket',
            points: 4,
            hint: 'Give water / feed (E)',
          },
        ],
        'coop',
      )
    case 'look':
    case 'spot':
    case 'spot_the_problem':
      return base('spot_the_problem', 'home', 'living_room_table_area', [
        {
          type: 'spot_the_problem',
          spot: 'table',
          points: 3,
          hint: 'Walk to the table and spot the problem',
        },
      ], 'table')
    case 'go_to':
      return base('go_to', 'home', 'living_room_sofa_area', [
        { type: 'go_to', spot: 'sofa', points: 3, hint: 'Walk to the sofa' },
      ])
    default:
      return null
  }
}
