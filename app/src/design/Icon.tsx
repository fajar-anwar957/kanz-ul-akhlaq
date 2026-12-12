import type { SVGProps } from 'react'

export type IconName =
  | 'home'
  | 'missions'
  | 'play'
  | 'billu'
  | 'me'
  | 'flame'
  | 'coin'
  | 'speaker'
  | 'lock'
  | 'back'
  | 'check'
  | 'star'
  | 'starOutline'
  | 'boy'
  | 'girl'
  | 'family'
  | 'animal'
  | 'plant'
  | 'book'
  | 'mosque'
  | 'heart'
  | 'seed'
  | 'spark'
  | 'hands'
  | 'bird'
  | 'chair'
  | 'cookie'
  | 'gift'
  | 'flower'
  | 'bag'
  | 'moon'
  | 'sun'
  | 'yarn'
  | 'bubble'
  | 'ball'
  | 'fish'
  | 'milk'
  | 'grass'
  | 'shirt'
  | 'cap'
  | 'rug'
  | 'lamp'
  | 'cushion'
  | 'shelf'
  | 'tree'
  | 'herb'
  | 'goat'
  | 'hen'
  | 'cow'
  | 'cat'
  | 'parrot'
  | 'none'
  | 'ammi'
  | 'abbu'
  | 'dada'
  | 'dadi'
  | 'brother'
  | 'sister'
  | 'hand'
  | 'mic'

type Props = SVGProps<SVGSVGElement> & {
  name: IconName
  size?: number
  title?: string
}

const stroke = {
  fill: 'none' as const,
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
}

function paths(name: IconName) {
  switch (name) {
    case 'home':
      return <><path {...stroke} d="M3 11.5 12 4l9 7.5" /><path {...stroke} d="M6 10.5V20h12v-9.5" /></>
    case 'missions':
      return <><path {...stroke} d="M12 3l2.2 4.6L19 8.2l-3.5 3.4.8 4.9L12 14.8 7.7 16.5l.8-4.9L5 8.2l4.8-.6L12 3z" /></>
    case 'play':
      return <><rect {...stroke} x="3" y="7" width="18" height="12" rx="3" /><path {...stroke} d="M8 11h2M14 11h2M9 15h6" /></>
    case 'billu':
    case 'cat':
      return <><path {...stroke} d="M6 14c0-4 2.5-7 6-7s6 3 6 7v3H6v-3z" /><path {...stroke} d="M7 8 5 4l4 2M17 8l2-4-4 2" /><circle cx="10" cy="13" r="0.8" fill="currentColor" /><circle cx="14" cy="13" r="0.8" fill="currentColor" /></>
    case 'me':
      return <><circle {...stroke} cx="12" cy="8" r="3.5" /><path {...stroke} d="M5 20c1.5-4 4-6 7-6s5.5 2 7 6" /></>
    case 'flame':
      return <path {...stroke} d="M12 3c2 3 5 4.5 5 8.5A5 5 0 0 1 7 11c0-2 1-3.5 2.5-4.5C9 9 10 10 12 8v-5z" />
    case 'coin':
      return <><circle {...stroke} cx="12" cy="12" r="8" /><path {...stroke} d="M12 7v10M9.5 9.5c.7-1 2-1.5 2.5-1.5s2 .6 2 1.8-1 1.7-2.5 2.1-2.5.9-2.5 2.2 1.2 1.9 2.8 1.9 2.1-.6 2.7-1.6" /></>
    case 'speaker':
      return <><path {...stroke} d="M4 10v4h3l5 4V6L7 10H4z" /><path {...stroke} d="M16 9a4 4 0 0 1 0 6M18.5 7a7 7 0 0 1 0 10" /></>
    case 'mic':
      return (
        <>
          <rect {...stroke} x="9" y="3" width="6" height="11" rx="3" />
          <path {...stroke} d="M6 11a6 6 0 0 0 12 0" />
          <path {...stroke} d="M12 17v4M9 21h6" />
        </>
      )
    case 'lock':
      return <><rect {...stroke} x="5" y="11" width="14" height="10" rx="2" /><path {...stroke} d="M8 11V8a4 4 0 0 1 8 0v3" /></>
    case 'back':
      return <path {...stroke} d="M14 6 8 12l6 6" />
    case 'check':
      return <path {...stroke} d="M5 12.5 9.5 17 19 7" />
    case 'star':
      return <path fill="currentColor" stroke="currentColor" strokeWidth="1" d="M12 3l2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 15.8 7.2 18l.9-5.4L4.2 8.7l5.4-.8L12 3z" />
    case 'starOutline':
      return <path {...stroke} d="M12 3l2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 15.8 7.2 18l.9-5.4L4.2 8.7l5.4-.8L12 3z" />
    case 'boy':
      return <><circle {...stroke} cx="12" cy="8" r="3.2" /><path {...stroke} d="M7 20c1-4 3-6 5-6s4 2 5 6" /><path {...stroke} d="M8 6.5c1-2 2.5-2.5 4-2.5" /></>
    case 'girl':
      return <><circle {...stroke} cx="12" cy="8" r="3.2" /><path {...stroke} d="M7 20c1-4 3-6 5-6s4 2 5 6" /><path {...stroke} d="M8.5 11.5 7 16h10l-1.5-4.5" /></>
    case 'book':
      return <><path {...stroke} d="M5 5h11a3 3 0 0 1 3 3v11H8a3 3 0 0 0-3 3V5z" /><path {...stroke} d="M5 19a3 3 0 0 1 3-3h11" /></>
    case 'mosque':
      return <><path {...stroke} d="M4 20V11l8-5 8 5v9" /><path {...stroke} d="M10 20v-5h4v5M12 6V3" /></>
    case 'heart':
      return <path {...stroke} d="M12 19s-7-4.4-7-9a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 4.6-7 9-7 9z" />
    case 'seed':
      return <><path {...stroke} d="M12 21V10" /><path {...stroke} d="M12 10c-4 0-6-3-6-6 4 0 6 3 6 6zM12 10c4 0 6-3 6-6-4 0-6 3-6 6z" /></>
    case 'spark':
      return <path {...stroke} d="M12 3v4M12 17v4M4.5 7.5l2.8 2.8M16.7 16.7l2.8 2.8M3 12h4M17 12h4M4.5 16.5l2.8-2.8M16.7 7.3l2.8-2.8" />
    case 'hands':
      return <path {...stroke} d="M8 13V7.5a1.5 1.5 0 0 1 3 0V13M11 12V6.5a1.5 1.5 0 0 1 3 0V13M14 12V8a1.5 1.5 0 0 1 3 0v7c0 3-2 5-5 5h-1c-3.5 0-6-2.2-6-5.5V11a1.5 1.5 0 0 1 3 0v2" />
    case 'bird':
      return <path {...stroke} d="M4 14c3-1 5-4 6-7 2 3 5 5 10 5-3 2-6 4-8 4-2 2-4 3-6 3 1-2 2-4 2-5z" />
    case 'chair':
      return <><path {...stroke} d="M7 10h10v4H7zM8 14v6M16 14v6M6 20h12M8 10V6h8v4" /></>
    case 'cookie':
      return <><circle {...stroke} cx="12" cy="12" r="8" /><circle cx="9" cy="10" r="1" fill="currentColor" /><circle cx="14" cy="9" r="1" fill="currentColor" /><circle cx="12" cy="14" r="1" fill="currentColor" /></>
    case 'gift':
      return <><rect {...stroke} x="4" y="9" width="16" height="11" rx="1" /><path {...stroke} d="M12 9v11M4 13h16M12 9c-2-3-5-3-5-1s2 2 5 1c3 1 5 0 5-1s-3-2-5 1z" /></>
    case 'flower':
      return <><circle {...stroke} cx="12" cy="12" r="2.5" /><path {...stroke} d="M12 4c2 2 2 4 0 6-2-2-2-4 0-6zM12 14c2 2 2 4 0 6-2-2-2-4 0-6zM4 12c2-2 4-2 6 0-2 2-4 2-6 0zM14 12c2-2 4-2 6 0-2 2-4 2-6 0z" /></>
    case 'bag':
      return <><path {...stroke} d="M5 8h14l-1.2 12H6.2L5 8z" /><path {...stroke} d="M9 8V6a3 3 0 0 1 6 0v2" /></>
    case 'moon':
      return <path {...stroke} d="M16 4.5A8 8 0 1 0 19.5 14 6.5 6.5 0 0 1 16 4.5z" />
    case 'sun':
      return <><circle {...stroke} cx="12" cy="12" r="4" /><path {...stroke} d="M12 2v2M12 20v2M4 12H2M22 12h-2M5 5l1.5 1.5M17.5 17.5 19 19M19 5l-1.5 1.5M5 19l1.5-1.5" /></>
    case 'yarn':
    case 'ball':
      return <><circle {...stroke} cx="12" cy="12" r="8" /><path {...stroke} d="M5 10c4 1 6 4 7 8M9 5c2 3 6 5 10 5M6 16c3-1 7 0 10 3" /></>
    case 'bubble':
      return <><circle {...stroke} cx="10" cy="11" r="5" /><circle {...stroke} cx="16" cy="15" r="3" /></>
    case 'fish':
      return <path {...stroke} d="M3 12c4-5 10-5 14 0-4 5-10 5-14 0zM17 12l4-3v6l-4-3zM8 11.5h.01" />
    case 'milk':
      return <path {...stroke} d="M8 5h8l1 4v11a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V9l1-4zM8 9h8" />
    case 'grass':
    case 'herb':
      return <path {...stroke} d="M12 21V10M12 14c-3-2-5-6-4-10 3 2 4 6 4 10zM12 12c3-1 5-5 5-9-3 2-4 5-5 9z" />
    case 'shirt':
      return <path {...stroke} d="M8 5 4 8l2 2 2-1v10h8V9l2 1 2-2-4-3-2 2h-4L8 5z" />
    case 'cap':
      return <path {...stroke} d="M4 14c1-5 4-8 8-8s7 3 8 8H4zM3 15h18" />
    case 'rug':
      return <path {...stroke} d="M4 8h16v10H4zM7 8v10M12 8v10M17 8v10" />
    case 'lamp':
      return <path {...stroke} d="M9 21h6M10 21v-4h4v4M8 10c0-3 1.8-5 4-5s4 2 4 5c0 2-1 3-2 4H10c-1-1-2-2-2-4z" />
    case 'cushion':
      return <path {...stroke} d="M5 9h14v9H5zM8 9V7h8v2" />
    case 'shelf':
      return <path {...stroke} d="M4 7h16M4 12h16M4 17h16M6 7v10M10 7v10M14 7v10M18 7v10" />
    case 'tree':
      return <path {...stroke} d="M12 22v-7M7 15c0-4 2.2-7 5-7s5 3 5 7H7zM9 10c0-3 1.5-5 3-5s3 2 3 5" />
    case 'goat':
      return <path {...stroke} d="M5 16c1-4 3-6 7-6s5 1 7 4M7 16v4M15 16v4M9 10 7 6M13 10l1.5-4" />
    case 'hen':
      return <path {...stroke} d="M7 15c0-4 3-7 7-6 1-2 3-3 4-2-2 2-2 4-1 5 2 1 3 3 2 5H7zM9 19h8" />
    case 'cow':
      return <path {...stroke} d="M5 14c1-4 3-6 7-6s6 2 7 6v4H5v-4zM8 18v2M16 18v2M8 9 6 6M16 9l2-3" />
    case 'parrot':
      return <path {...stroke} d="M8 18c0-6 3-10 7-11 1 2 1 4 0 6 3 0 5 2 5 4H9c-1 2-2 3-3 4" />
    case 'plant':
      return <path {...stroke} d="M12 22v-8M12 14c-4 0-6-3-6-6 4 0 6 3 6 6zM12 12c3-1 5-4 5-7-3 1-4 4-5 7zM8 22h8" />
    case 'animal':
      return <path {...stroke} d="M6 14c0-3 2-6 6-6s6 3 6 6v4H6v-4zM8 8 6 5M16 8l2-3" />
    case 'family':
      return <><circle {...stroke} cx="8" cy="8" r="2.5" /><circle {...stroke} cx="16" cy="8" r="2.5" /><path {...stroke} d="M3 19c1-3 3-5 5-5s4 2 5 5M11 19c1-3 3-5 5-5s4 2 5 5" /></>
    case 'none':
      return <><circle {...stroke} cx="12" cy="12" r="8" /><path {...stroke} d="M7 7l10 10" /></>
    case 'ammi':
      return <><circle {...stroke} cx="12" cy="8" r="3" /><path {...stroke} d="M6 20c1.2-4 3.2-6 6-6s4.8 2 6 6M8 5c1.5-2 6-2 8 0" /></>
    case 'abbu':
      return <><circle {...stroke} cx="12" cy="8" r="3" /><path {...stroke} d="M6 20c1.2-4 3.2-6 6-6s4.8 2 6 6M8 6h8" /></>
    case 'dada':
    case 'dadi':
      return <><circle {...stroke} cx="12" cy="9" r="3" /><path {...stroke} d="M6 20c1.2-3.5 3.2-5.5 6-5.5s4.8 2 6 5.5M8 6h8M9 4h6" /></>
    case 'brother':
      return <><circle {...stroke} cx="12" cy="8" r="3" /><path {...stroke} d="M7 20c1-4 3-6 5-6s4 2 5 6" /></>
    case 'sister':
      return <><circle {...stroke} cx="12" cy="8" r="3" /><path {...stroke} d="M7 20c1-4 3-6 5-6s4 2 5 6M8.5 12 7 17h10l-1.5-5" /></>
    case 'hand':
      return <path {...stroke} d="M9 11V6.5a1.5 1.5 0 0 1 3 0V11M12 10V5.5a1.5 1.5 0 0 1 3 0V11M15 10.5V7a1.5 1.5 0 0 1 3 0v7.5c0 3-2.2 5.5-5.5 5.5H14c-3.2 0-5.5-2-5.5-5V12A1.5 1.5 0 0 1 11 10.5" />
    default:
      return <circle {...stroke} cx="12" cy="12" r="8" />
  }
}

export function Icon({ name, size = 22, title, className = '', ...rest }: Props) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={`icon icon-${name} ${className}`.trim()}
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
      {...rest}
    >
      {title ? <title>{title}</title> : null}
      {paths(name)}
    </svg>
  )
}
