/**
 * ActionIcons — I pittogrammi delle due azioni che completano una macchina
 *
 *  - DocUploadIcon   foglio con la freccia in su: «carico un documento»
 *  - WorkLogIcon     cartellina con la chiave inglese: «registro un lavoro»
 *
 * Disegnati con Higgsfield (SVG nativo) e ripuliti a mano: sagome piene,
 * con la freccia e la chiave ritagliate, perché si riconoscano prima di
 * leggere l'etichetta, anche col sole o coi guanti. Stessa firma delle
 * icone Lucide (size, className, style; strokeWidth si ignora): il colore
 * viene da currentColor.
 */

function PictoIcon({ size = 24, className, style, title, children }) {
  return (
    <svg
      viewBox="0 0 1024 1024"
      width={size}
      height={size}
      className={className}
      style={style}
      fill="currentColor"
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : 'true'}
      focusable="false"
    >
      {title && <title>{title}</title>}
      {children}
    </svg>
  )
}

export function DocUploadIcon({ strokeWidth: _ignored, ...props }) {
  return (
    <PictoIcon {...props}>
      <path
        fillRule="evenodd"
        d="M258 96H560V304Q560 368 624 368H860Q866 384 866 404V852Q866 952 766 952H258Q158 952 158 852V196Q158 96 258 96ZM608 112Q618 118 628 128L834 334H640Q608 334 608 302ZM487 429L345 571Q323 593 340 617Q349 630 368 630H442V794Q442 844 490 844H534Q582 844 582 794V630H656Q675 630 684 617Q701 593 679 571L537 429Q512 405 487 429Z"
      />
    </PictoIcon>
  )
}

export function WorkLogIcon({ strokeWidth: _ignored, ...props }) {
  return (
    <PictoIcon {...props}>
      <path
        fillRule="evenodd"
        d="M240 220H280V276Q280 320 324 320H700Q744 320 744 276V220H784C833 220 872 259 872 308V886C872 935 833 974 784 974H240C190 974 150 934 150 884V310C150 260 190 220 240 220ZM620 402C535 398 474 474 488 550C491 564 490 572 479 583L326 736C300 762 300 794 323 817C346 840 378 840 404 814L561 657C571 647 580 650 594 653C675 671 749 609 744 527C743 515 740 502 735 491L677 549C669 557 658 560 647 557L615 549C604 546 596 538 593 527L585 495C582 484 585 473 593 465L651 407C641 404 630 402 620 402Z"
      />
      <path d="M350 174H386Q400 174 401 159C407 104 452 62 510 62C568 62 613 104 619 159Q620 174 634 174H666C692 174 714 196 714 222V276Q714 290 700 290H324Q306 290 306 272V222C306 196 325 174 350 174Z" />
    </PictoIcon>
  )
}
