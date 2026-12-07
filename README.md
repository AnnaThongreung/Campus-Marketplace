# Campus Marketplace 🎓🛒

🔗 **Live Demo:** [https://s7g03.l.ake.app/](https://s7g03.l.ake.app/)

A full-stack web application designed for university students to buy, sell, and trade items within their campus community. Built with a relational database backend and role-based access control for Users, Administrators, and Developers.

---

## ✨ Key Features

- **Role-Based Dashboards:** Dedicated interfaces and permissions tailored for **Users** (buyers/sellers), **Administrators** (moderation & oversight), and **Developers** (system monitoring).
- **Item Listings & Marketplace Management:** Browse, search, filter, post, and manage product listings across campus categories.
- **Relational Database Architecture:** Powered by a normalized **14-table MySQL database** utilizing **database triggers** and **stored procedures** to automate data integrity, transaction logging, and status updates.
- **RESTful API Backend:** Structured server-side routing and business logic built with Node.js and Express.js.

---

## 🛠️ Tech Stack

- **Frontend:** HTML5, CSS3, Vanilla JavaScript
- **Backend:** Node.js, Express.js
- **Database:** MySQL (Triggers, Stored Procedures, Relational Schema)
- **Tools:** Visual Studio Code, MySQL Workbench

---

## ⏳ The Process

I started by designing the relational database schema in MySQL to map out how students, product listings, orders, and system logs interact across 14 normalized tables.

Next, I built the backend RESTful APIs using Node.js and Express.js to handle authentication, listing creation, search filtering, and database queries. To keep data consistent without extra application-level overhead, I implemented database triggers and stored procedures directly inside MySQL.

With the backend connected, I developed the frontend interfaces in HTML, CSS, and JavaScript—creating separate dashboard views and permissions for regular Users, Administrators, and Developers.

Finally, I tested end-to-end user flows with sample datasets (`demo_data.sql`), verified edge cases across different user roles, and deployed the live application so anyone can interact with it directly.

---

## 📚 What I Learned

During this project, I gained hands-on experience connecting a multi-table relational database to a full-stack web application, which strengthened both my backend architecture and problem-solving skills.

- **Database Automation (Triggers & Stored Procedures):** Implementing triggers and stored procedures taught me how to enforce data integrity and automate repetitive status updates directly at the database layer rather than relying solely on backend code.
- **Role-Based Access Control (RBAC):** Designing distinct workflows for Users, Admins, and Developers helped me understand how to structure API routes and UI permissions securely for different types of users.
- **Full-Stack Integration & Debugging:** Connecting Vanilla JavaScript fetch requests to Express endpoints and MySQL queries improved my ability to trace data flow and debug across the entire stack.

---

## 📂 Project Structure

```text
Campus-Marketplace/
├── marketplace-v2.9/
│   ├── public/            # HTML, CSS, and client-side JavaScript files
│   ├── src/               # Node.js & Express.js server, routes, and controllers
│   ├── sql-laptop/        # Additional MySQL scripts and queries
│   ├── storage/           # Uploaded product and item assets
│   ├── schema.sql         # MySQL database schema (14 tables, triggers, stored procedures)
│   ├── demo_data.sql      # Sample dataset for testing
│   ├── .env.example       # Environment variable template
│   └── package.json       # Project dependencies and scripts
└── README.md              # Project documentation
