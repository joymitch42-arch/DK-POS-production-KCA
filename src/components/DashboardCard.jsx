export default function DashboardCard({ title, value, icon, variant = "default", subtitle, onClick }) {
  // Enhanced color variants with better visibility in light mode
  const variantClasses = {
    default: 'bg-white dark:bg-card border-gray-300 dark:border-border shadow-md dark:shadow-lg',
    primary: 'bg-blue-50 dark:bg-primary/20 border-blue-300 dark:border-primary/50 shadow-md dark:shadow-lg',
    success: 'bg-[#F5E6D3] dark:bg-[#2C1810]/20 border-[#D4AF37] dark:border-[#D4AF37]/50 shadow-md dark:shadow-lg',
    warning: 'bg-orange-50 dark:bg-warning/20 border-orange-300 dark:border-warning/50 shadow-md dark:shadow-lg',
    destructive: 'bg-red-50 dark:bg-destructive/20 border-red-300 dark:border-destructive/50 shadow-md dark:shadow-lg',
    secondary: 'bg-purple-50 dark:bg-secondary/20 border-purple-300 dark:border-secondary/50 shadow-md dark:shadow-lg',
    accent: 'bg-teal-50 dark:bg-accent/20 border-teal-300 dark:border-accent/50 shadow-md dark:shadow-lg',
  }
  
  // Enhanced base classes with better contrast
  const shadowClasses = 'hover:shadow-2xl dark:shadow-2xl'
  const borderClasses = 'border-2'
  const baseClasses = `${variantClasses[variant]} rounded-xl p-4 sm:p-6 hover:scale-[1.02] transition-all duration-300 touch-manipulation ${shadowClasses} ${borderClasses}`
  const interactiveClasses = onClick ? 'cursor-pointer active:scale-[0.98]' : ''
  
  // Determine font size based on value length for better responsive display
  const getValueFontSize = (val) => {
    if (!val && val !== 0) return 'text-2xl sm:text-3xl'
    const valStr = String(val)
    const parts = valStr.split(' ')
    const numericPart = parts.length > 1 ? parts.slice(1).join(' ') : valStr // Get the number part after 'KES' or the whole value
    const length = numericPart.length
    
    // Adjust font size based on number length
    if (length > 10) return 'text-xl sm:text-2xl' // Very large numbers (100,000+)
    if (length > 7) return 'text-2xl sm:text-3xl' // Large numbers (10,000+)
    return 'text-3xl sm:text-4xl' // Normal numbers
  }
  
  return (
    <div 
      className={`${baseClasses} ${interactiveClasses}`}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onClick()
        }
      } : undefined}
    >
      <div className="flex items-start justify-between mb-3 sm:mb-4">
        <h3 className="text-xs sm:text-sm font-bold text-gray-600 dark:text-muted-foreground uppercase tracking-wider">{title}</h3>
        <span className="text-3xl sm:text-4xl opacity-90 hover:opacity-100 transition-all duration-200 hover:scale-110">{icon}</span>
      </div>
      <div className="mb-2 min-h-14 sm:min-h-16">
        {(() => {
          if (!value && value !== 0) return null
          const valueStr = String(value)
          const parts = valueStr.split(' ')
          if (parts.length >= 2) {
            const valueFontSize = getValueFontSize(valueStr)
            return (
              <>
                <p className="text-xs sm:text-sm text-gray-500 dark:text-muted-foreground/80 mb-1 font-medium">{parts[0]}</p>
                <p className={`${valueFontSize} font-black text-gray-900 dark:text-foreground wrap-break-word leading-tight tracking-tight`}>
                  {parts.slice(1).join(' ')}
                </p>
              </>
            )
          } else {
            const valueFontSize = getValueFontSize(valueStr)
            return <p className={`${valueFontSize} font-black text-gray-900 dark:text-foreground wrap-break-word leading-tight tracking-tight`}>{valueStr}</p>
          }
        })()}
      </div>
      {subtitle && (
        <p className="text-xs sm:text-sm text-gray-600 dark:text-muted-foreground mt-2 flex items-center gap-2 font-medium">
          <span className="inline-block w-2 h-2 bg-blue-500 dark:bg-primary/60 rounded-full animate-pulse"></span>
          {subtitle}
        </p>
      )}
    </div>
  )
}
