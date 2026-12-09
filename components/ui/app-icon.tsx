import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faArrowDown,
  faArrowRightArrowLeft,
  faArrowTrendDown,
  faArrowTrendUp,
  faArrowUpRightFromSquare,
  faArrowsRotate,
  faBox,
  faBuilding,
  faCalendarDays,
  faChartLine,
  faChevronDown,
  faCircleExclamation,
  faCircleQuestion,
  faCoins,
  faCreditCard,
  faDownload,
  faFileExcel,
  faFilter,
  faFolderOpen,
  faGear,
  faGaugeHigh,
  faMagnifyingGlass,
  faMoon,
  faPen,
  faPlus,
  faReceipt,
  faRightFromBracket,
  faShieldHalved,
  faSun,
  faTrashCan,
  faUsers,
  faWallet,
  faXmark,
  type IconDefinition,
} from '@fortawesome/free-solid-svg-icons'

const icons = {
  arrowDown: faArrowDown,
  arrowLeftRight: faArrowRightArrowLeft,
  arrowTrendDown: faArrowTrendDown,
  arrowTrendUp: faArrowTrendUp,
  arrowUpRight: faArrowUpRightFromSquare,
  arrowsRotate: faArrowsRotate,
  box: faBox,
  building: faBuilding,
  calendar: faCalendarDays,
  chart: faChartLine,
  chevronDown: faChevronDown,
  circleAlert: faCircleExclamation,
  circleHelp: faCircleQuestion,
  coins: faCoins,
  creditCard: faCreditCard,
  download: faDownload,
  fileExcel: faFileExcel,
  filter: faFilter,
  folder: faFolderOpen,
  gear: faGear,
  gauge: faGaugeHigh,
  search: faMagnifyingGlass,
  moon: faMoon,
  pencil: faPen,
  plus: faPlus,
  receipt: faReceipt,
  signOut: faRightFromBracket,
  shield: faShieldHalved,
  sun: faSun,
  trash: faTrashCan,
  users: faUsers,
  wallet: faWallet,
  close: faXmark,
} satisfies Record<string, IconDefinition>

export type AppIconName = keyof typeof icons

export function AppIcon({ name, size = 16, className, title }: {
  name: AppIconName
  size?: number
  className?: string
  title?: string
}) {
  return <FontAwesomeIcon
    icon={icons[name]}
    className={className}
    title={title}
    aria-hidden={title ? undefined : true}
    style={{ width: size, height: size }}
  />
}
