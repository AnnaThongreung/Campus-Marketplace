# Campus Marketplace 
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

## 📂 Project Structure

```text
campus-marketplace/
├── public/            # HTML, CSS, and client-side JavaScript files
├── src/               # Node.js & Express.js server, routes, and controllers
├── sql-laptop/        # Additional MySQL scripts and queries
├── storage/           # Uploaded product and item assets
├── schema.sql         # MySQL database schema (14 tables, triggers, stored procedures)
├── demo_data.sql      # Sample dataset for testing
├── .env.example       # Environment variable template
├── package.json       # Project dependencies and scripts
└── README.md          # Project documentation
