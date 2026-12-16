import type { ReactNode } from 'react'
import type { FleetCategory } from '@/lib/types'

/**
 * Side views of each machine type, drawn in centimetres with the ground at y = 0, so they can stand
 * side by side at true relative size. Colours come from the .machine-* classes in globals.css:
 * `body` is paintwork, `dark` is running gear, `cut` is whatever is behind the drawing.
 */
interface Drawing {
  left: number
  width: number
  height: number
  art: ReactNode
}

function Wheel({ x, r }: { x: number; r: number }) {
  return (
    <>
      <circle className="cut" cx={x} cy={-r} r={r + 9} />
      <circle className="dark" cx={x} cy={-r} r={r} />
      <circle className="cut" cx={x} cy={-r} r={r * 0.5} />
      <circle className="dark" cx={x} cy={-r} r={r * 0.2} />
    </>
  )
}
const Ribs = ({ from, to, step, top, bottom }: { from: number; to: number; step: number; top: number; bottom: number }) =>
  Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => <rect key={i} className="cut" x={from + i * step} y={top} width={6} height={bottom - top} />)

const DRAWINGS: Record<FleetCategory, Drawing> = {
  LIGHT_COMMERCIAL: {
    left: 4,
    width: 534,
    height: 186,
    art: (
      <>
        <path className="body" d="M8-48V-112H181V-48Z" />
        <path className="body" d="M188-48V-114L207-175Q210-183 219-183H338Q349-183 356-175L400-120 500-109Q523-105 527-88L531-48Z" />
        <path className="cut" d="M207-118 221-167H273V-118ZM282-118V-167H337L374-118Z" />
        <rect className="cut" x={8} y={-92} width={173} height={5} />
        <rect className="dark" x={516} y={-62} width={22} height={18} rx={4} />
        <rect className="dark" x={4} y={-60} width={20} height={14} rx={3} />
        <Wheel x={106} r={39} />
        <Wheel x={428} r={39} />
      </>
    ),
  },
  MEDIUM_CARGO: {
    left: 0,
    width: 742,
    height: 276,
    art: (
      <>
        <rect className="dark" x={8} y={-100} width={720} height={26} />
        <path className="body" d="M0-108V-262H546V-108Z" />
        <Ribs from={72} to={500} step={78} top={-262} bottom={-108} />
        <rect className="cut" x={0} y={-188} width={546} height={5} />
        <path className="body" d="M560-66V-258Q560-272 574-272H680Q694-272 699-259L732-150 736-66Z" />
        <path className="cut" d="M626-158V-247H679L706-158Z" />
        <rect className="dark" x={716} y={-84} width={26} height={24} rx={4} />
        <Wheel x={132} r={46} />
        <Wheel x={634} r={46} />
      </>
    ),
  },
  HEAVY_HAULAGE: {
    left: -12,
    width: 884,
    height: 352,
    art: (
      <>
        <rect className="dark" x={16} y={-126} width={836} height={28} />
        <path className="body" d="M14-136-10-322H590L612-348H716V-332H632L606-304 586-136Z" />
        <Ribs from={92} to={520} step={92} top={-312} bottom={-136} />
        <path className="body" d="M644-84V-306Q644-318 656-318H806Q820-318 825-304L860-184 864-84Z" />
        <path className="cut" d="M722-194V-290H804L832-194Z" />
        <rect className="dark" x={840} y={-100} width={32} height={30} rx={4} />
        <Wheel x={138} r={54} />
        <Wheel x={266} r={54} />
        <Wheel x={746} r={54} />
      </>
    ),
  },
  EARTHMOVING: {
    left: -14,
    width: 678,
    height: 352,
    art: (
      <>
        <path className="dark" d="M112-104H138L128-14H140V0H92V-14H108Z" />
        <path className="body" d="M118-88 34-318 56-348 94-340 168-104Z" />
        <path className="cut" d="M24-346 88-354 52-110-12-118Z" />
        <path className="body" d="M34-346 78-350 42-122 4-126Z" />
        <path className="dark" d="M-6-122 48-118 66-72 48-50 34-58 20-44 8-54-8-42Q-18-86-6-122Z" />
        <path className="body" d="M146-58V-138H330V-100H488V-58Z" />
        <path className="body" d="M318-92V-190L458-176Q482-172 484-152L488-92Z" />
        <Ribs from={420} to={460} step={16} top={-156} bottom={-118} />
        <path className="body" d="M160-146V-284H306L324-190V-146Z" />
        <rect className="dark" x={146} y={-300} width={176} height={16} rx={5} />
        <path className="cut" d="M174-196V-272H230V-196ZM240-180V-272H295L311-180Z" />
        <path className="cut" d="M326-172 342-188 484-166 582-84 560-54 466-126Z" />
        <path className="dark" d="M334-162 346-178 480-156 574-78 560-62 470-138Z" />
        <path className="body" d="M548-104 590-100Q584-40 612-24L664 0H560L544-10Z" />
        <Wheel x={222} r={78} />
        <Wheel x={424} r={52} />
      </>
    ),
  },
  HEAVY_EXCAVATION: {
    left: -26,
    width: 876,
    height: 440,
    art: (
      <>
        <path className="dark" d="M330-138 462-372 474-366 344-130Z" />
        <path className="body" d="M222-170Q380-432 466-436 500-438 740-340L730-300 486-382Q440-380 300-160Z" />
        <path className="dark" d="M498-432 704-384 702-371 494-418Z" />
        <path className="cut" d="M684-392 748-398 838-96 784-80Z" />
        <path className="body" d="M692-384 738-390 826-100 794-90Z" />
        <path className="dark" d="M786-96 834-102Q856-40 802 0L786-12 770 0 754-12 738 0 712-22Q776-34 786-96Z" />
        <rect className="dark" x={140} y={-116} width={170} height={26} />
        <path className="body" d="M-26-124V-214Q-26-236-2-238L206-242V-124Z" />
        <Ribs from={36} to={110} step={18} top={-214} bottom={-158} />
        <path className="cut" d="M206-116V-316H326L358-190V-116Z" />
        <path className="body" d="M214-124V-294Q214-306 226-306H308Q318-306 321-296L348-188V-124Z" />
        <path className="cut" d="M230-194V-290H305L331-194Z" />
        <rect className="dark" x={0} y={-92} width={436} height={92} rx={46} />
        <rect className="cut" x={30} y={-66} width={376} height={40} rx={20} />
        {[62, 124, 186, 248, 310, 372].map((x) => (
          <circle key={x} className="dark" cx={x} cy={-46} r={15} />
        ))}
      </>
    ),
  },
}

export const machineWidth = (category: FleetCategory) => DRAWINGS[category].width

/** Decorative: the machine's name is always written next to it. */
export default function Machine({ category, className = '' }: { category: FleetCategory; className?: string }) {
  const { left, width, height, art } = DRAWINGS[category]
  return (
    <svg viewBox={`${left} ${-height} ${width} ${height}`} className={className} aria-hidden="true" focusable="false">
      {art}
    </svg>
  )
}

/** A person in a hard hat at the same scale, in outline because the client brings the operator. */
export function OperatorOutline({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="-4 -190 88 190" className={className} aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth={6} strokeLinejoin="round">
        <path d="M17-158Q17-186 40-186T63-158Z" />
        <path d="M24-155Q25-134 40-134T56-155" />
        <path d="M40-126H56Q68-125 70-112L78-62H64L60-84V-4H20V-84L16-62H2L10-112Q12-125 24-126ZM40-64V-4" />
      </g>
    </svg>
  )
}
