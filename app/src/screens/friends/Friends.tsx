import { useNavigate } from 'react-router-dom'
import { ScreenShell } from '../../design/ScreenShell'
import { WorldHUD } from '../../design/WorldHUD'
import { Button } from '../../design/Button'
import { play } from '../../sound'
import { haptic } from '../../haptics'
import { useRewards } from '../../state/rewards'
import { useProfile } from '../../state/profile'

const FRIENDS = [
  { id: 'bilal', name: 'Bilal', portrait: 'yusuf_cheer.svg', line: 'Race you to the park!', place: '/world/park' },
  { id: 'mariyam', name: 'Mariyam', portrait: 'mariyam_happy.svg', line: 'Let’s cook with Ammi!', place: '/world/kitchen' },
  { id: 'billu', name: 'Billu', portrait: 'billu_happy.svg', line: 'Mrrp! Play with me.', place: '/billu' },
  { id: 'ahmad', name: 'Ahmad', portrait: 'yusuf_idle.svg', line: 'See you at school!', place: '/world/school' },
  { id: 'shamma', name: 'Shamma', portrait: 'mariyam_cheer.svg', line: 'Want to share a story?', place: '/story' },
  { id: 'hamza', name: 'Hamza', portrait: 'yusuf_talk.svg', line: 'Come change outfits in the shop!', place: '/shop' },
]

export function FriendsScreen() {
  const navigate = useNavigate()
  const activeId = useProfile((state) => state.activeId)
  const addCoins = useRewards((state) => state.addCoins)

  return (
    <ScreenShell>
      <WorldHUD />
      <div className="friends">
        <h2>Friends</h2>
        <p>Say hello and visit together.</p>
        <div className="friends-grid">
          {FRIENDS.map((friend) => (
            <button
              key={friend.id}
              type="button"
              className="friend-card"
              onClick={() => {
                play('tap')
                haptic(8)
                addCoins(activeId, 3)
                navigate(friend.place)
              }}
            >
              <img src={`/portraits/${friend.portrait}`} alt="" />
              <strong>{friend.name}</strong>
              <small>{friend.line}</small>
            </button>
          ))}
        </div>
        <Button variant="ghost" onClick={() => navigate('/')}>Back to map</Button>
      </div>
    </ScreenShell>
  )
}
