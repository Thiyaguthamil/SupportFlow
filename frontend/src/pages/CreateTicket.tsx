import { useState, useEffect } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { useAuth } from '../auth'
import { api } from '../api'
import { Category } from '../types'

export function CreateTicket() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [categories, setCategories] = useState<Category[]>([])
  const [isLoadingCategories, setIsLoadingCategories] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [formData, setFormData] = useState({
    categoryId: '',
    subject: '',
    description: '',
    product: '',
    priority: 'medium',
    channel: 'email',
  })

  useEffect(() => {
    async function fetchCategories() {
      try {
        const data = await api.getCategories()
        setCategories(data)
      } catch (err) {
        console.error('Failed to load categories:', err)
      } finally {
        setIsLoadingCategories(false)
      }
    }
    fetchCategories()
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user) return

    setError(null)
    setIsSubmitting(true)

    try {
      const ticket = await api.createTicket({
        categoryId: Number(formData.categoryId),
        subject: formData.subject,
        description: formData.description,
        product: formData.product || undefined,
        priority: formData.priority as 'low' | 'medium' | 'high' | 'critical',
        channel: formData.channel as 'email' | 'phone' | 'chat' | 'social_media',
      })

      navigate(`/tickets/${ticket.id}`)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to create ticket'
      setError(message)
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    setFormData((prev) => ({ ...prev, [e.target.name]: e.target.value }))
  }

  if (isLoadingCategories) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-600"></div>
      </div>
    )
  }

  return (
    <div className="max-w-2xl mx-auto">
      <div className="mb-6">
        <Link to="/tickets" className="text-sm text-gray-500 hover:text-gray-700 mb-2 inline-block">
          ← Back to Tickets
        </Link>
        <h1 className="text-2xl font-bold text-gray-900">Create New Ticket</h1>
      </div>

      {error && (
        <div className="mb-6 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="card p-6 space-y-6">
        <div>
          <label htmlFor="categoryId" className="label">Category *</label>
          <select
            id="categoryId"
            name="categoryId"
            value={formData.categoryId}
            onChange={handleChange}
            required
            className="input"
            disabled={isSubmitting}
          >
            <option value="">Select a category</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>{cat.name}</option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="subject" className="label">Subject *</label>
          <input
            id="subject"
            name="subject"
            type="text"
            value={formData.subject}
            onChange={handleChange}
            required
            minLength={5}
            maxLength={255}
            className="input"
            placeholder="Brief summary of your issue"
            disabled={isSubmitting}
          />
        </div>

        <div>
          <label htmlFor="description" className="label">Description *</label>
          <textarea
            id="description"
            name="description"
            value={formData.description}
            onChange={handleChange}
            required
            minLength={10}
            rows={6}
            className="input resize-none"
            placeholder="Describe your issue in detail..."
            disabled={isSubmitting}
          />
        </div>

        <div>
          <label htmlFor="product" className="label">Product</label>
          <input
            id="product"
            name="product"
            type="text"
            value={formData.product}
            onChange={handleChange}
            maxLength={100}
            className="input"
            placeholder="Product name (optional)"
            disabled={isSubmitting}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="priority" className="label">Priority *</label>
            <select
              id="priority"
              name="priority"
              value={formData.priority}
              onChange={handleChange}
              required
              className="input"
              disabled={isSubmitting}
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
          </div>

          <div>
            <label htmlFor="channel" className="label">Channel *</label>
            <select
              id="channel"
              name="channel"
              value={formData.channel}
              onChange={handleChange}
              required
              className="input"
              disabled={isSubmitting}
            >
              <option value="email">Email</option>
              <option value="phone">Phone</option>
              <option value="chat">Chat</option>
              <option value="social_media">Social Media</option>
            </select>
          </div>
        </div>

        <div className="pt-4 border-t border-gray-200 flex justify-end gap-3">
          <Link to="/tickets" className="btn-secondary">
            Cancel
          </Link>
          <button type="submit" className="btn-primary" disabled={isSubmitting}>
            {isSubmitting ? 'Creating...' : 'Create Ticket'}
          </button>
        </div>
      </form>
    </div>
  )
}
