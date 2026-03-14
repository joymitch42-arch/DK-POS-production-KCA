"use client"

import LoginForm from "../components/LoginForm"

export default function LoginPage({ onLogin }) {
  return (
    <div className="min-h-screen bg-linear-to-br from-[#2C1810] via-[#1a0f0a] to-[#2C1810] dark:from-gray-900 dark:via-gray-950 dark:to-gray-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="bg-[#F5F1E8] dark:bg-gray-800 backdrop-blur-sm rounded-2xl shadow-2xl p-8 border-2 border-[#D4AF37]/30 dark:border-[#D4AF37]/50">
          <div className="text-center mb-8">
            {/* DK POS Logo */}
            <div className="mb-6 bg-white/10 rounded-2xl p-4 mx-auto w-fit">
              <img 
                src="/dkposlogo.png" 
                alt="DK POS" 
                className="h-56 w-auto mx-auto"
                onError={(e) => {
                  // Fallback if logo fails to load
                  e.target.style.display = 'none'
                  const fallback = document.createElement('div')
                  fallback.className = 'h-40 w-40 mx-auto bg-linear-to-br from-[#D4AF37] to-[#B8941F] rounded-xl flex items-center justify-center shadow-lg'
                  fallback.innerHTML = '<span class="text-[#2C1810] text-5xl font-extrabold">MT</span>'
                  e.target.parentNode.appendChild(fallback)
                }}
              />
            </div>
            <p className="text-sm text-[#8B7355] dark:text-gray-300 mt-3">Sign in to your account</p>
          </div>
          
          <LoginForm onLogin={onLogin} />
        </div>
        
        {/* Footer tagline */}
        <p className="text-center text-[#D4AF37] dark:text-[#E5C158] text-sm mt-6 font-serif italic">
          "Premium wines, exceptional spirits, impeccable service"
        </p>
      </div>
    </div>
  )
}
