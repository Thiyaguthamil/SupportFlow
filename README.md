# SupportFlow

Customer support management and analytics platform.

## Tech Stack

**Frontend**
- React 18 + TypeScript
- Vite
- Tailwind CSS
- React Router v7
- Recharts

**Backend**
- Node.js + Express + TypeScript
- MySQL 8.0+ (mysql2)
- JWT Authentication
- Zod validation

**Analytics**
- Python 3.11+
- Pandas + NumPy
- MySQL Connector
- Matplotlib + Seaborn
- Jupyter Notebooks

**Development**
- Monorepo with npm workspaces
- ESLint + TypeScript strict mode
- Concurrent dev servers

## Project Structure

```
supportflow/
├── frontend/          # React + Vite + TypeScript
│   ├── src/
│   │   ├── components/
│   │   ├── pages/
│   │   ├── hooks/
│   │   ├── utils/
│   │   └── types/
│   └── ...
├── backend/           # Node.js + Express + TypeScript
│   ├── src/
│   │   ├── routes/
│   │   ├── controllers/
│   │   ├── middleware/
│   │   ├── services/
│   │   ├── db/
│   │   ├── config/
│   │   ├── utils/
│   │   └── types/
│   └── ...
├── analytics/         # Python analytics
│   ├── src/
│   ├── notebooks/
│   └── data/
├── database/          # SQL schema
│   └── schema.sql
├── package.json       # Root workspace config
└── .env.example
```

## Getting Started

### Prerequisites
- Node.js 20+
- npm 10+
- MySQL 8.0+
- Python 3.11+ (for analytics)

### Installation

1. Clone the repository
2. Install root dependencies:
   ```bash
   npm install
   ```

3. Copy environment file:
   ```bash
   cp .env.example .env
   ```
   Edit `.env` with your database credentials.

4. Set up the database:
   ```bash
   # Create database in MySQL
   mysql -u root -p -e "CREATE DATABASE supportflow CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
   
   # Run migrations
   npm run db:migrate
   
   # Seed development data
   npm run db:seed
   ```

5. Install analytics dependencies (optional):
   ```bash
   cd analytics
   pip install -r requirements.txt
   ```

### Development

Start all services:
```bash
npm run dev
```

Or individually:
```bash
npm run dev:frontend  # http://localhost:5173
npm run dev:backend   # http://localhost:3000
```

### Building

```bash
npm run build
```

### Linting & Type Checking

```bash
npm run lint
npm run typecheck
```

## Database Schema

See `database/schema.sql` for the complete schema.

Core tables:
- `users` - Customers, agents, admins
- `categories` - Ticket categories
- `tickets` - Support tickets
- `ticket_messages` - Conversation messages
- `ticket_assignments` - Agent assignments
- `feedback` - Customer satisfaction ratings
- `ticket_events` - Audit trail

## Ticket Lifecycle

```
open → assigned → in_progress → waiting_customer → resolved → closed
```

## Ticket Priorities

- low
- medium
- high
- critical

## Channels

- email
- phone
- chat
- social_media

## Roles

- **Customer**: Create tickets, view own tickets, communicate with agents
- **Agent**: View assigned tickets, manage queue, resolve tickets
- **Admin**: Full access, dashboard, user management, analytics

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | /api/health | Health check |
| POST | /api/auth/login | Login |
| POST | /api/auth/register | Register |
| GET | /api/auth/me | Current user |
| GET | /api/tickets | List tickets |
| GET | /api/tickets/:id | Get ticket |
| POST | /api/tickets | Create ticket |
| PATCH | /api/tickets/:id | Update ticket |
| POST | /api/tickets/:id/messages | Add message |
| GET | /api/users | List users (admin) |
| GET | /api/users/agents | List agents |
| GET | /api/categories | List categories |
| POST | /api/categories | Create category (admin) |

## License

MIT