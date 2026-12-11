# AI Test Case Generator

> 📚 Architecture, development log, decisions and roadmap: see [docs/](docs/README.md). API reference: `http://localhost:5001/api/docs` (Swagger) while the backend is running.
>
> 🌐 Deploying for testers (Vercel + a small server): see [deploy/README.md](deploy/README.md).

An intelligent web application that leverages AI to help testers generate comprehensive test cases from software requirements using various software testing techniques.

## 🚀 Project Overview

The AI Test Case Generator is a web application designed to help QA engineers, developers, and students create and manage test cases more efficiently.

The application provides a project-based workflow where users can create projects, manage software requirements, select testing techniques, and generate structured test cases using AI.

The system is designed to act as an intermediary between users and AI providers. It uses an AI Orchestrator to prepare prompts based on the selected testing technique and communicate with external AI provider APIs.

## ✨ Features

### 🔐 User Authentication

* **Keycloak Authentication**: Handles user registration, login, and authentication
* **JWT Authentication**: Secures communication between the frontend and backend
* **User Accounts**: Links authenticated Keycloak users with application data stored in MySQL

### 📁 Project Management

* **Dashboard**: View and manage the user's test case projects
* **Create Projects**: Create projects with a name and description
* **Project Ownership**: Each project belongs to the authenticated user
* **Project-Based Workflow**: Organize requirements and test cases within individual projects

### 🧪 Testing Techniques Supported

* **Equivalence Partitioning (EP)**: Divides input data into valid and invalid partitions
* **Boundary Value Analysis (BVA)**: Tests values at and around the boundaries of input ranges
* **Decision Table Testing**: Creates test cases based on combinations of conditions and actions
* **State Transition Testing**: Tests allowed and forbidden moves between the system's states
* **Syntax Testing**: Tests inputs with a defined format (email, date, ID code) with valid values and values that break each format rule
* **Combinatorial (Pairwise) Testing**: Covers every pair of values of several parameters (role, device, payment…) with a small set of test cases
* **Use Case (Scenario-Based) Testing**: Follows whole user tasks: the main flow, alternative flows and error flows

Testers pick one or more techniques, or let the AI choose. Techniques are defined in `backend/ai/techniques.js` (see [docs/ai-providers.md](docs/ai-providers.md)).

### 🤖 AI-Assisted Test Case Generation

The application uses an AI Orchestrator to help prepare prompts and communicate with external AI providers.

The planned workflow is:

```text
User Requirement
       ↓
Select Testing Technique
       ↓
AI Orchestrator
       ↓
Prepared AI Prompt
       ↓
AI Provider API
       ↓
Generated Test Cases
```

The architecture is designed to allow integration with different AI providers rather than depending on a single AI service.

### 🌐 Multilingual Interface

The web application supports:

* **English**
* **Thai**

Internationalization is implemented using `i18next` and `react-i18next`.

Users can switch between languages through the language switcher in the application interface.

## 🛠 Tech Stack

### Frontend

* **React 19** - Frontend UI library
* **TypeScript** - Type-safe JavaScript
* **Vite** - Fast build tool and development server
* **Tailwind CSS** - Utility-first CSS framework
* **i18next** - Internationalization framework
* **react-i18next** - React integration for i18next
* **Keycloak JavaScript Adapter** - Frontend authentication integration

### Backend

* **Node.js** - JavaScript runtime
* **Express.js** - Web framework
* **Prisma** - ORM for database access
* **jose** - JWT verification
* **Google Generative AI (Gemini)** - AI integration
* **OpenAI API** - AI provider integration
* **CORS** - Cross-origin resource sharing
* **dotenv** - Environment variable management

### Database

* **MySQL** - Relational database
* **Prisma ORM** - Database schema and queries

### Authentication

* **Keycloak** - Identity and access management
* **OpenID Connect** - Authentication protocol
* **JWT** - Secure API authentication

### Development Tools

* **Docker** - Containerization
* **Git / GitLab** - Version control
* **Postman** - API testing
* **MySQL Workbench** - Database management
* **VS Code** - Development environment

## 📋 Prerequisites

Before running this application, make sure you have the following installed:

* **Node.js** (version 18 or higher)
* **npm** (comes with Node.js)
* **MySQL**
* **Docker Desktop**
* **Git**

Depending on the AI provider being used, an appropriate AI API key may also be required.
## 🔑 Keycloak setup (login)

Keycloak runs in Docker. The app's realm (the `ai-test-case-frontend` client, the login theme, registration and **Google login**) is in `keycloak/realm/ai-test-case-generator-realm.json` and is created automatically on Keycloak's first start. Nothing has to be clicked together by hand.

1. Copy `.env.example` to `.env` (in this folder, next to `docker-compose.yml`) and fill in `GOOGLE_CLIENT_SECRET`. Ask a teammate for the value: it is shared privately and never committed.
2. Start Keycloak: `docker compose up -d`. The admin console is at http://localhost:8080 (admin / admin).
3. Log in to the app with a new account, or with **Continue with Google**. While the team's Google OAuth app is in "Testing" mode, only Google accounts added as **test users** in Google Cloud Console can use Google login.

**Already had Keycloak running before the realm file existed?** The import never overwrites an existing realm. Reset once with `docker compose down -v` (this deletes your local Keycloak accounts), then `docker compose up -d`.

**Changed a Keycloak setting that the team needs?** Export the realm again and commit it:

```bash
docker exec keycloak /opt/keycloak/bin/kcadm.sh config credentials --server http://localhost:8080 --realm master --user admin --password admin
docker exec keycloak /opt/keycloak/bin/kcadm.sh create realms/ai-test-case-generator/partial-export \
  -q exportClients=true -q exportGroupsAndRoles=true -o > keycloak/realm/ai-test-case-generator-realm.json
```

The export masks secrets as `**********`. Before committing, replace the Google one with `${GOOGLE_CLIENT_SECRET}` (Keycloak fills it in from `.env` on import), and check that no other real secret is in the file.
