// Schematic zone view: base zone (admin-drawn, solid), AI adjustment (dashed), user trail.
// Real app renders this on MapLibre tiles; screenshots use the schematic (no tile network).
const ROT = { W: 0, S: -90, SE: -45, E: 180, N: 90 }

export default function ZoneMap({ coast = 'W', color = '#fb923c', safe = false, h = 190 }) {
  const rot = coast ? ROT[coast] ?? 0 : 0
  const id = Math.random().toString(36).slice(2, 7)
  return (
    <svg viewBox="0 0 400 240" width="100%" height={h} style={{ display: 'block' }}>
      <defs>
        <pattern id={`g${id}`} width="16" height="16" patternUnits="userSpaceOnUse">
          <path d="M16 0H0V16" fill="none" stroke="rgba(255,255,255,.045)" strokeWidth="1" />
        </pattern>
        <linearGradient id={`sea${id}`} x1="0" x2="1">
          <stop offset="0" stopColor="#0b3a5c" /><stop offset="1" stopColor="#0f4c75" />
        </linearGradient>
        <radialGradient id={`dot${id}`}><stop offset="0" stopColor={color} stopOpacity=".55" /><stop offset="1" stopColor={color} stopOpacity="0" /></radialGradient>
        <clipPath id={`c${id}`}><rect width="400" height="240" rx="18" /></clipPath>
      </defs>
      <g clipPath={`url(#c${id})`}>
        <rect width="400" height="240" fill="#11151c" />
        <rect width="400" height="240" fill={`url(#g${id})`} />
        <g transform={`rotate(${rot} 200 120)`}>
          {coast ? (
            <>
              {/* sea */}
              <path d="M-200,-200 L95,-200 C120,-40 80,40 110,120 C135,200 90,300 100,440 L-200,440Z" fill={`url(#sea${id})`} />
              {[0, 1, 2].map(i => (
                <path key={i} d={`M${40 + i * 18},-60 C${70 + i * 18},40 ${30 + i * 18},140 ${60 + i * 18},300`} stroke="rgba(255,255,255,.08)" fill="none" strokeWidth="1.2" />
              ))}
              {/* AI adjustment: buffer pushed inland */}
              <path d="M95,-200 C120,-40 80,40 110,120 C135,200 90,300 100,440 L190,440 C180,300 215,200 200,120 C180,40 215,-40 185,-200Z"
                fill={safe ? 'transparent' : color} fillOpacity=".10" stroke={color} strokeOpacity={safe ? .35 : .9} strokeDasharray="6 6" strokeWidth="1.6" />
              {/* base zone (admin-drawn) */}
              <path d="M95,-200 C120,-40 80,40 110,120 C135,200 90,300 100,440 L150,440 C140,300 175,200 160,120 C140,40 170,-40 145,-200Z"
                fill={color} fillOpacity={safe ? .12 : .28} stroke={color} strokeWidth="1.6" />
              {/* promenade / road */}
              <path d="M300,-200 C285,0 310,200 290,440" stroke="rgba(255,255,255,.12)" strokeWidth="10" fill="none" />
            </>
          ) : (
            <>
              <path d="M120,40 C180,10 260,30 280,90 C300,150 250,210 180,205 C110,200 70,150 80,100 C85,70 100,50 120,40Z"
                fill={safe ? 'transparent' : color} fillOpacity=".10" stroke={color} strokeOpacity={safe ? .35 : .9} strokeDasharray="6 6" strokeWidth="1.6" />
              <path d="M145,70 C185,50 240,65 250,105 C258,145 225,180 180,175 C135,170 115,140 120,110 C123,90 130,78 145,70Z"
                fill={color} fillOpacity={safe ? .12 : .3} stroke={color} strokeWidth="1.6" />
              <path d="M-20,215 C100,190 260,230 420,180" stroke="rgba(255,255,255,.12)" strokeWidth="10" fill="none" />
            </>
          )}
        </g>
        {/* trail + user (not rotated, always readable) */}
        {(() => {
          const end = safe ? [300, 150] : coast ? [178, 118] : [200, 118]
          const d = safe ? 'M360,225 C340,200 330,180 300,150' : `M370,215 C330,200 290,190 260,160 S210,130 ${end[0]},${end[1]}`
          return (
            <>
              <path d={d} stroke="#e5e7eb" strokeOpacity=".75" strokeWidth="2.2" fill="none" strokeDasharray="1 5" strokeLinecap="round" />
              <circle cx={end[0]} cy={end[1]} r="34" fill={`url(#dot${id})`} />
              <circle cx={end[0]} cy={end[1]} r="7.5" fill="#fff" />
              <circle cx={end[0]} cy={end[1]} r="4.5" fill={color} />
            </>
          )
        })()}
      </g>
    </svg>
  )
}
