"use client"

import { calculateCartTotals, formatKES } from "../utils/pricing"

export default function ReceiptModal({ items, subtotal, discount, total, paymentMethod, splitPayment, onClose, onNewSale, currentUser, transactionTimestamp }) {
  // Ensure items is an array
  const receiptItems = Array.isArray(items) ? items : []
  
  const cartTotals = calculateCartTotals(receiptItems, discount, 0.16)
  const receiptNumber = `RCP-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
  // Use transaction timestamp if provided (for printing historical receipts), otherwise use current date/time
  const receiptDate = transactionTimestamp ? new Date(transactionTimestamp) : new Date()
  const dateStr = receiptDate.toLocaleDateString('en-KE', { year: 'numeric', month: 'long', day: 'numeric' })
  const timeStr = receiptDate.toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  
  const handlePrint = () => {
    window.print()
  }

  const handleNewSale = () => {
    if (onNewSale) {
      onNewSale()
    } else {
      onClose()
    }
  }
  
  return (
    <div className="fixed inset-0 bg-black/80 flex  justify-center p-2 z-100 backdrop-blur-sm">
      <div className="bg-white rounded-lg shadow-2xl max-w-md w-full border-2 border-black relative max-h-[92vh] flex flex-col print:max-h-none print:h-auto print:overflow-visible print:border-0 print:shadow-none print:rounded-none print:max-w-[80mm] print:block">
        <style>{`
          @media print {
            .print-hide { display: none !important; }
            
            /* Thermal Printer Optimization */
            @page {
              size: 80mm auto;
              margin: 0 !important;
              padding: 0 !important;
            }
            
            html, body {
              margin: 0 !important;
              padding: 0 !important;
              width: 80mm !important;
            }
            
            * {
              margin: 0;
              padding: 0;
              box-sizing: border-box;
            }
            
            /* Reset body margin */
            body {
              margin: 0 !important;
              padding: 0 !important;
              width: 80mm !important;
            }
            
            /* Main receipt container */
            .receipt-container {
              width: 80mm !important;
              max-width: 80mm !important;
              font-family: 'Courier New', monospace !important;
              font-size: 12pt !important;
              line-height: 1.4 !important;
              color: #000 !important;
              background: #fff !important;
              padding: 0 2mm 2mm 2mm !important;
              margin-top: 0 !important;
              overflow: visible !important;
              height: auto !important;
              max-height: none !important;
              flex: none !important;
              min-height: 0 !important;
            }
            
            /* First child (header) should have no top margin/padding */
            .receipt-container > div:first-child {
              margin-top: 0 !important;
              padding-top: 0 !important;
            }
            
            /* Make everything use full width */
            .receipt-container * {
              max-width: 100% !important;
              box-sizing: border-box !important;
            }
            
            /* Logo sizing for thermal */
            .receipt-logo {
              width: 50mm !important;
              height: auto !important;
              max-height: 45mm !important;
              margin: 0 auto 1mm auto !important;
              display: block !important;
            }
            
            /* Text sizing for thermal */
            .thermal-header {
              font-size: 16pt !important;
              font-weight: 900 !important;
              text-align: center !important;
              margin: 2mm 0 !important;
              line-height: 1.2 !important;
            }
            
            .thermal-subheader {
              font-size: 11pt !important;
              font-weight: 900 !important;
              text-align: center !important;
              margin: 1mm 0 !important;
              line-height: 1.2 !important;
            }
            
            .thermal-divider {
              border-top: 1px dashed #000 !important;
              margin: 2mm 0 !important;
            }
            
            .thermal-line {
              font-size: 12pt !important;
              font-weight: 900 !important;
              margin: 1mm 0 !important;
              line-height: 1.3 !important;
            }
            
            .thermal-total {
              font-size: 14pt !important;
              font-weight: 900 !important;
              margin: 2mm 0 !important;
              border-top: 2px solid #000 !important;
              padding-top: 2mm !important;
              line-height: 1.3 !important;
            }
            
            /* Item lines */
            .receipt-item {
              page-break-inside: avoid;
              margin: 1.5mm 0 !important;
              font-size: 12pt !important;
              font-weight: 900 !important;
              line-height: 1.3 !important;
            }
            
            .receipt-item > div {
              font-size: 12pt !important;
              font-weight: 900 !important;
            }
            
            .receipt-item .text-\[9px\] {
              font-size: 10pt !important;
              font-weight: 900 !important;
            }
            
            /* Footer text */
            .thermal-footer {
              font-size: 9pt !important;
              font-weight: 900 !important;
              text-align: center !important;
              margin: 1mm 0 !important;
              line-height: 1.3 !important;
            }
            
            /* M-Pesa section */
            .thermal-footer + div > .thermal-subheader {
              font-size: 14pt !important;
              font-weight: 900 !important;
            }
            
            /* All text should be bold */
            span, p, div, h1, h2 {
              font-weight: 900 !important;
            }
          }
        `}</style>
        <button
          onClick={onClose}
          className="absolute top-2 right-2 z-10 w-6 h-6 flex items-center justify-center rounded-lg bg-gray-200 hover:bg-gray-300 text-black transition-colors print:hidden"
          title="Close"
          aria-label="Close modal"
        >
          <span className="text-lg font-bold" aria-hidden="true">×</span>
        </button>
        
        {/* Receipt Container - Optimized for Thermal Printing */}
        <div className="receipt-container bg-white overflow-y-auto flex-1 min-h-0 print:overflow-visible print:h-auto print:flex-none">
          {/* Header */}
          <div className="border-b border-black bg-white p-1 print:pt-0">
            {/* DK POS Logo */}
            <div className="receipt-logo w-12 h-12 mx-auto bg-white print:w-auto print:h-auto print:mt-0">
              <img 
                src="/dkposlogo.png" 
                alt="DK POS" 
                className="w-full h-full object-contain"
                onError={(e) => {
                  e.target.style.display = 'none'
                  const fallback = document.createElement('div')
                  fallback.className = 'w-full h-full bg-linear-to-br from-[#D4AF37] to-[#B8941F] rounded-lg flex items-center justify-center print:bg-black'
                  const span = document.createElement('span')
                  span.className = 'text-[#2C1810] text-sm font-extrabold print:text-white'
                  span.textContent = 'MT'
                  fallback.appendChild(span)
                  e.target.parentNode.appendChild(fallback)
                }}
              />
            </div>
            <h1 className="thermal-header text-[13px] font-black text-black text-center leading-none mt-0.5">DK POS</h1>
            <p className="thermal-subheader text-[10px] font-black text-black text-center leading-none">POINT OF SALE SYSTEM</p>
            <h2 className="thermal-subheader text-[12px] font-black text-black text-center border-y border-black py-1 mt-0.5">RECEIPT</h2>
            
            {/* Receipt Details */}
            <div className="mt-1 space-y-1 text-[11px] print:text-[10pt]">
              <div className="thermal-line text-[10px] print:text-[9pt]">
                <div className="flex justify-between">
                  <span className="font-black text-black">{dateStr}</span>
                  <span className="font-black text-black">{timeStr}</span>
                </div>
              </div>

              {currentUser && (
                <div className="thermal-line flex justify-between">
                  <span className="font-black text-black">Cashier:</span>
                  <span className="font-black text-black">{currentUser.name}</span>
                </div>
              )}
            </div>
          </div>

          {/* Items List */}
          <div className="border-t border-dashed border-gray-400 my-1"></div>
          <div className="px-1">
            {receiptItems.length > 0 ? (
              receiptItems.map((item, index) => (
                <div key={item.id || index} className="receipt-item thermal-line border-b border-dashed border-gray-300 py-1">
                <div className="flex justify-between text-[11px] print:text-[10pt]">
                  <span className="font-black text-black flex-1">{item.name}</span>
                  <span className="font-black text-black ml-2">{formatKES(item.price * item.quantity)}</span>
                </div>
                <div className="text-[10px] print:text-[9pt] font-black text-black">
                  {item.quantity} × {formatKES(item.price)}
                </div>
              </div>
              ))
            ) : (
              <div className="receipt-item thermal-line py-1">
                <div className="text-[11px] print:text-[10pt] text-center text-black/70">
                  No items found
                </div>
              </div>
            )}
          </div>

          {/* Totals Section */}
          <div className="border-t border-dashed border-gray-400 my-1"></div>
          <div className="px-1 space-y-1 text-[11px] print:text-[10pt]">
            <div className="thermal-line flex justify-between">
              <span className="font-black text-black">Subtotal:</span>
              <span className="text-black font-black">{formatKES(cartTotals.subtotal)}</span>
            </div>
            {discount > 0 && (
              <div className="thermal-line flex justify-between">
                <span className="font-black text-black">Discount:</span>
                <span className="text-black font-black">-{formatKES(cartTotals.discountAmount)}</span>
              </div>
            )}
            <div className="thermal-line flex justify-between">
              <span className="font-black text-black">Before VAT:</span>
              <span className="text-black font-black">{formatKES(cartTotals.priceBeforeVAT)}</span>
            </div>
            <div className="thermal-line flex justify-between">
              <span className="font-black text-black">VAT (16%):</span>
              <span className="text-black font-black">{formatKES(cartTotals.totalVAT)}</span>
            </div>
            <div className="thermal-total flex justify-between font-black text-[13px] print:text-[12pt] border-t-2 border-black pt-1 mt-1">
              <span className="text-black">TOTAL:</span>
              <span className="text-black">{formatKES(cartTotals.total)}</span>
            </div>
            <div className="thermal-line flex justify-between border-b border-black pb-1">
              <span className="font-black text-black">Payment:</span>
              <span className="text-black font-black uppercase">{paymentMethod}</span>
            </div>
            {/* Split Payment Breakdown */}
            {paymentMethod === 'split' && splitPayment && (
              <div className="mt-1 pt-1 border-t border-dashed border-black">
                <div className="thermal-line flex justify-between">
                  <span className="font-medium text-black">Cash:</span>
                  <span className="text-black font-medium">{formatKES(splitPayment.cashAmount)}</span>
                </div>
                <div className="thermal-line flex justify-between">
                  <span className="font-medium text-black">M-Pesa:</span>
                  <span className="text-black font-medium">{formatKES(splitPayment.mpesaAmount)}</span>
                </div>
                {splitPayment.mpesaCode && (
                  <div className="thermal-line flex justify-between text-[9px] print:text-[8pt]">
                    <span className="text-gray-700">M-Pesa Ref:</span>
                    <span className="text-black">{splitPayment.mpesaCode}</span>
                  </div>
                )}
                {splitPayment.change > 0 && (
                  <div className="thermal-line flex justify-between font-bold">
                    <span className="text-black">Change:</span>
                    <span className="text-black">{formatKES(splitPayment.change)}</span>
                  </div>
                )}
              </div>
            )}
          </div>



          {/* Footer - Minimal */}
          <div className="border-t-2 border-black my-1"></div>
          <div className="thermal-footer text-center text-[8px] print:text-[8pt] text-black py-0.5">
            <p className="font-black">Thank you for your business!</p>
            <p className="font-medium">Tel: 0729239973</p>
            <p className="font-medium">Email: dkmbugua70@gmail.com</p>
          </div>
        </div>

        {/* Footer with action buttons - ALWAYS VISIBLE */}
        <div className="p-2 border-t-2 border-black bg-white shrink-0 print:hidden">
          <div className="flex gap-2">
            <button
              onClick={handlePrint}
              className="flex-1 bg-blue-600 hover:bg-blue-700 text-white font-bold py-2 px-3 rounded-lg transition-colors flex items-center justify-center gap-1.5 text-sm"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="6 9 6 2 18 2 18 9" />
                <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                <rect x="6" y="14" width="12" height="8" />
              </svg>
              Print
            </button>
            <button
              onClick={handleNewSale}
              className="flex-1 bg-[#2C1810] hover:bg-[#3D2318] text-white font-bold py-2 px-3 rounded-lg transition-colors text-sm"
            >
              New Sale
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
