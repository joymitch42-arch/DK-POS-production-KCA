"use client"

import { useState, useMemo } from "react"
import { getImageSrc } from "../utils/images"
import { calculatePricingMetrics, formatKES } from "../utils/pricing"

const PRODUCT_CATEGORIES = [
  "Red Wine",
  "White Wine",
  "Rosé Wine",
  "Sparkling Wine",
  "Whisky",
  "Vodka",
  "Rum",
  "Gin",
  "Tequila",
  "Brandy",
  "Liqueur",
  "Beer",
  "Spirits",
  "Mixers",
  "Other"
]

export default function AddProductModal({ onAdd, onClose }) {
  const [formData, setFormData] = useState({
    name: "",
    sku: "",
    costPrice: 0,
    sellingPrice: 0,
    price: 0, // Keep for backward compatibility
    quantity: 0,
    reorderLevel: 10,
    category: "Red Wine",
    image: "/drink.png",
    expiryDate: "", // New field for expiry tracking
    alcoholPercentage: 0,
    bottleSize: "750ml",
    kebsNumber: "",
    inventoryUnits: "bottle",
    vatRate: 0.16
  })

  // Calculate pricing metrics in real-time
  const pricingMetrics = useMemo(() => {
    if (formData.sellingPrice > 0 && formData.costPrice > 0) {
      return calculatePricingMetrics(formData.sellingPrice, formData.costPrice, 0.16)
    }
    return null
  }, [formData.sellingPrice, formData.costPrice])

  const handleChange = (e) => {
    const { name, value } = e.target
    
    // List of numeric fields that should be parsed as numbers
    const numericFields = ["costPrice", "sellingPrice", "price", "quantity", "reorderLevel", "alcoholPercentage", "vatRate"]
    
    const newData = {
      ...formData,
      [name]: numericFields.includes(name) ? Number.parseFloat(value) || 0 : value,
    }
    
    // Update price for backward compatibility (use selling price as main price)
    if (name === "sellingPrice") {
      newData.price = Number.parseFloat(value) || 0
    }
    
    setFormData(newData)
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    
    const sanitizedName = formData.name?.trim().replace(/<[^>]*>/g, '')
    if (!sanitizedName || sanitizedName.length < 1) {
      alert("Product name is required")
      return
    }
    if (sanitizedName.length > 200) {
      alert("Product name is too long (max 200 characters)")
      return
    }
    if (formData.sellingPrice <= 0) {
      alert("Selling price must be greater than 0")
      return
    }
    if (formData.sellingPrice > 10000000) {
      alert("Selling price exceeds maximum allowed value")
      return
    }
    
    // Calculate VAT and metrics before saving
    const metrics = pricingMetrics || calculatePricingMetrics(formData.sellingPrice, formData.costPrice, 0.16)
    
    // Generate SKU if not provided (for products without barcodes)
    const finalData = {
      ...formData,
      name: sanitizedName,
      sku: (formData.sku?.trim().replace(/<[^>]*>/g, '') || `PROD-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`).slice(0, 50),
      kebsNumber: formData.kebsNumber?.trim().replace(/<[^>]*>/g, '').slice(0, 50) || '',
      vatAmount: metrics.vatAmount,
      profit: metrics.profit,
      margin: metrics.markup
    }
    
    onAdd(finalData)
    setFormData({
      name: "",
      sku: "",
      costPrice: 0,
      sellingPrice: 0,
      price: 0,
      quantity: 0,
      reorderLevel: 10,
      category: "Groceries",
      image: "/drink.png",
      expiryDate: "",
    })
    setImagePreview("/drink.png")
  }

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50 backdrop-blur-sm">
      <div className="bg-card rounded-lg shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col border-2 border-border my-4">
        <div className="p-6 border-b border-border">
          <h2 className="text-2xl font-bold text-foreground">Add New Product</h2>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4">
          {/* Product Image - Fixed to drink.png */}
          <div className="border-2 border-border rounded-lg p-4 text-center">
            <label className="block text-sm font-medium text-foreground mb-2">Product Image</label>
            <div className="flex flex-col items-center gap-2">
              <img 
                src={getImageSrc("/drink.png")}
                alt="Product preview" 
                className="w-32 h-32 object-cover rounded-lg border-2 border-border"
              />
              <p className="text-xs text-muted-foreground">All products use standard image</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-foreground mb-2">Product Name *</label>
              <input
                type="text"
                name="name"
                value={formData.name}
                onChange={handleChange}
                className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
                placeholder="e.g., Johnnie Walker Black Label"
                required
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-foreground mb-2">Category *</label>
              <select
                name="category"
                value={formData.category}
                onChange={handleChange}
                className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
              >
                {PRODUCT_CATEGORIES.map(cat => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-foreground mb-2">
                Product Code/SKU (optional)
                <span className="text-xs text-muted-foreground ml-1 block">Scan barcode or type</span>
              </label>
              <input
                type="text"
                name="sku"
                value={formData.sku}
                onChange={handleChange}
                className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
                placeholder="Scan barcode or enter SKU..."
                autoFocus
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-foreground mb-2">Quantity *</label>
              <input
                type="number"
                name="quantity"
                value={formData.quantity}
                onChange={handleChange}
                className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
                placeholder="e.g., 10"
                min="0"
              />
            </div>
          </div>

          {/* Pricing Section with VAT Breakdown */}
          <div className="bg-linear-to-br from-[#6B0F1A]/5 to-[#D4AF37]/5 border border-[#D4AF37]/30 rounded-lg p-4 space-y-3">
            <h3 className="text-sm font-semibold text-foreground mb-2 flex items-center gap-2">
              💰 Pricing (VAT-Inclusive)
              <span className="text-xs font-normal text-muted-foreground">(Kenya 16% VAT)</span>
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-foreground mb-2">
                  Cost Price (KES)
                  <span className="text-xs text-muted-foreground ml-1 block">(from vendor)</span>
                </label>
                <input
                  type="number"
                  name="costPrice"
                  value={formData.costPrice}
                  onChange={handleChange}
                  className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#D4AF37] focus:border-[#D4AF37] bg-card text-foreground"
                  min="0"
                  step="0.01"
                  placeholder="0.00"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-foreground mb-2">
                  Selling Price (KES) *
                  <span className="text-xs text-muted-foreground ml-1 block">(to customer)</span>
                </label>
                <input
                  type="number"
                  name="sellingPrice"
                  value={formData.sellingPrice}
                  onChange={handleChange}
                  className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#D4AF37] focus:border-[#D4AF37] bg-card text-foreground"
                  min="0"
                  step="0.01"
                  placeholder="0.00"
                  required
                />
              </div>
            </div>
            
            {/* Real-time Pricing Metrics Display */}
            {pricingMetrics && (
              <div className="bg-card/50 rounded-lg p-3 space-y-2 border border-[#D4AF37]/20">
                <div className="flex justify-between items-center text-xs">
                  <span className="text-muted-foreground">Price before VAT:</span>
                  <span className="font-semibold text-foreground">{formatKES(pricingMetrics.priceBeforeVAT)}</span>
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="text-muted-foreground">VAT Amount (16%):</span>
                  <span className="font-semibold text-[#D4AF37]">{formatKES(pricingMetrics.vatAmount)}</span>
                </div>
                <div className="flex justify-between items-center text-xs pt-2 border-t border-border">
                  <span className="text-muted-foreground">Profit:</span>
                  <span className={`font-bold ${pricingMetrics.profit > 0 ? 'text-success' : 'text-destructive'}`}>
                    {formatKES(pricingMetrics.profit)}
                  </span>
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="text-muted-foreground">Margin:</span>
                  <span className={`font-bold ${pricingMetrics.margin > 0 ? 'text-success' : 'text-destructive'}`}>
                    {pricingMetrics.margin.toFixed(2)}%
                  </span>
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="text-muted-foreground">Markup:</span>
                  <span className="font-semibold text-[#6B0F1A]">
                    {pricingMetrics.markup.toFixed(2)}%
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Wines & Spirits Specific Fields */}
          <div className="bg-linear-to-br from-[#D4AF37]/5 to-[#6B0F1A]/5 border border-[#6B0F1A]/30 rounded-lg p-4 space-y-3">
            <h3 className="text-sm font-semibold text-foreground mb-2">🍷 Alcohol Product Details</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-foreground mb-2">
                  Alcohol %
                  <span className="text-xs text-muted-foreground ml-1 block">(ABV)</span>
                </label>
                <input
                  type="number"
                  name="alcoholPercentage"
                  value={formData.alcoholPercentage}
                  onChange={handleChange}
                  className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#D4AF37] focus:border-[#D4AF37] bg-card text-foreground"
                  min="0"
                  max="100"
                  step="0.1"
                  placeholder="e.g., 40.0"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-foreground mb-2">Bottle Size</label>
                <select
                  name="bottleSize"
                  value={formData.bottleSize}
                  onChange={handleChange}
                  className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#D4AF37] focus:border-[#D4AF37] bg-card text-foreground"
                >
                  <option value="330ml">330ml</option>
                  <option value="350ml">350ml</option>
                  <option value="500ml">500ml</option>
                  <option value="750ml">750ml</option>
                  <option value="1L">1 Liter</option>
                  <option value="1.5L">1.5 Liters</option>
                  <option value="other">Other</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-foreground mb-2">
                  KEBS License Number
                  <span className="text-xs text-muted-foreground ml-1 block">(optional)</span>
                </label>
                <input
                  type="text"
                  name="kebsNumber"
                  value={formData.kebsNumber}
                  onChange={handleChange}
                  className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#D4AF37] focus:border-[#D4AF37] bg-card text-foreground"
                  placeholder="KEBS-2024-XXXX"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-foreground mb-2">Inventory Unit</label>
                <select
                  name="inventoryUnits"
                  value={formData.inventoryUnits}
                  onChange={handleChange}
                  className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#D4AF37] focus:border-[#D4AF37] bg-card text-foreground"
                >
                  <option value="bottle">Bottle</option>
                  <option value="case">Case</option>
                  <option value="pack">Pack</option>
                </select>
              </div>
            </div>
          </div>

          {/* Stock & Expiry Section */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-foreground mb-2">
                Low Stock Alert
                <span className="text-xs text-muted-foreground ml-1 block">(reorder when below)</span>
              </label>
              <input
                type="number"
                name="reorderLevel"
                value={formData.reorderLevel}
                onChange={handleChange}
                className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
                min="0"
                placeholder="10"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-foreground mb-2">
                Expiry Date (Optional)
                <span className="text-xs text-muted-foreground ml-1 block">(if applicable)</span>
              </label>
              <input
                type="date"
                name="expiryDate"
                value={formData.expiryDate}
                onChange={handleChange}
                className="w-full px-4 py-2 border-2 border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary bg-card text-foreground"
                min={new Date().toISOString().split('T')[0]}
              />
            </div>
          </div>

          <div className="flex gap-3 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2.5 border-2 border-border text-foreground font-semibold rounded-lg hover:bg-muted transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex-1 px-4 py-2.5 bg-primary hover:bg-primary/90 text-primary-foreground font-semibold rounded-lg transition-colors shadow-lg"
            >
              Add Product
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
