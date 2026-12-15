from datetime import date, datetime
from pathlib import Path
import sqlite3

from flask import Flask, jsonify, render_template, request, abort

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "taskflow.db"

app = Flask(__name__)


def get_db():
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    return connection


def init_db():
    with get_db() as db:
        db.execute("""
            CREATE TABLE IF NOT EXISTS tasks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                description TEXT DEFAULT '',
                category TEXT NOT NULL DEFAULT 'Личное',
                priority TEXT NOT NULL DEFAULT 'Средний',
                due_date TEXT DEFAULT '',
                completed INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            )
        """)
        db.commit()


def task_dict(row):
    return {
        "id": row["id"],
        "title": row["title"],
        "description": row["description"],
        "category": row["category"],
        "priority": row["priority"],
        "due_date": row["due_date"],
        "completed": bool(row["completed"]),
        "created_at": row["created_at"],
    }


@app.get("/")
def index():
    return render_template("index.html")


@app.get("/api/tasks")
def list_tasks():
    status = request.args.get("status", "all")
    category = request.args.get("category", "all")
    search = request.args.get("search", "").strip()
    query = "SELECT * FROM tasks WHERE 1=1"
    params = []

    if status == "active":
        query += " AND completed=0"
    elif status == "completed":
        query += " AND completed=1"

    if category != "all":
        query += " AND category=?"
        params.append(category)

    if search:
        query += " AND (title LIKE ? OR description LIKE ?)"
        params.extend([f"%{search}%", f"%{search}%"])

    query += """
        ORDER BY completed ASC,
        CASE priority WHEN 'Высокий' THEN 0 WHEN 'Средний' THEN 1 ELSE 2 END,
        CASE WHEN due_date='' THEN 1 ELSE 0 END,
        due_date ASC,
        id DESC
    """
    with get_db() as db:
        rows = db.execute(query, params).fetchall()
    return jsonify([task_dict(row) for row in rows])


@app.get("/api/stats")
def stats():
    today = date.today().isoformat()
    with get_db() as db:
        total = db.execute("SELECT COUNT(*) FROM tasks").fetchone()[0]
        completed = db.execute("SELECT COUNT(*) FROM tasks WHERE completed=1").fetchone()[0]
        active = total - completed
        overdue = db.execute(
            "SELECT COUNT(*) FROM tasks WHERE completed=0 AND due_date<>'' AND due_date<?",
            (today,)
        ).fetchone()[0]
    return jsonify({
        "total": total,
        "completed": completed,
        "active": active,
        "overdue": overdue,
        "progress": round(completed / total * 100) if total else 0
    })


@app.post("/api/tasks")
def create_task():
    data = request.get_json(silent=True) or {}
    title = str(data.get("title", "")).strip()
    if not title:
        return jsonify({"error": "У задачи должно быть название."}), 400

    category = str(data.get("category", "Личное"))
    priority = str(data.get("priority", "Средний"))
    if category not in ["Работа", "Учёба", "Личное", "Здоровье"]:
        category = "Личное"
    if priority not in ["Высокий", "Средний", "Низкий"]:
        priority = "Средний"

    due_date = str(data.get("due_date", "")).strip()
    if due_date:
        try:
            datetime.strptime(due_date, "%Y-%m-%d")
        except ValueError:
            return jsonify({"error": "Неверный формат даты."}), 400

    with get_db() as db:
        cur = db.execute("""
            INSERT INTO tasks (title, description, category, priority, due_date, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
        """, (
            title[:120],
            str(data.get("description", "")).strip()[:500],
            category,
            priority,
            due_date,
            datetime.now().isoformat(timespec="seconds")
        ))
        db.commit()
        row = db.execute("SELECT * FROM tasks WHERE id=?", (cur.lastrowid,)).fetchone()
    return jsonify(task_dict(row)), 201


@app.patch("/api/tasks/<int:task_id>")
def update_task(task_id):
    data = request.get_json(silent=True) or {}
    allowed = {"title", "description", "category", "priority", "due_date", "completed"}
    updates = {key: value for key, value in data.items() if key in allowed}
    if not updates:
        return jsonify({"error": "Нет данных для обновления."}), 400

    if "title" in updates:
        updates["title"] = str(updates["title"]).strip()[:120]
        if not updates["title"]:
            return jsonify({"error": "Название не может быть пустым."}), 400
    if "description" in updates:
        updates["description"] = str(updates["description"]).strip()[:500]
    if "category" in updates and updates["category"] not in ["Работа", "Учёба", "Личное", "Здоровье"]:
        return jsonify({"error": "Неизвестная категория."}), 400
    if "priority" in updates and updates["priority"] not in ["Высокий", "Средний", "Низкий"]:
        return jsonify({"error": "Неизвестный приоритет."}), 400
    if "completed" in updates:
        updates["completed"] = 1 if updates["completed"] else 0
    if "due_date" in updates and updates["due_date"]:
        try:
            datetime.strptime(str(updates["due_date"]), "%Y-%m-%d")
        except ValueError:
            return jsonify({"error": "Неверный формат даты."}), 400

    fields = ", ".join(f"{key}=?" for key in updates)
    values = list(updates.values()) + [task_id]
    with get_db() as db:
        cur = db.execute(f"UPDATE tasks SET {fields} WHERE id=?", values)
        if cur.rowcount == 0:
            return jsonify({"error": "Задача не найдена."}), 404
        db.commit()
        row = db.execute("SELECT * FROM tasks WHERE id=?", (task_id,)).fetchone()
    return jsonify(task_dict(row))


@app.delete("/api/tasks/<int:task_id>")
def delete_task(task_id):
    with get_db() as db:
        cur = db.execute("DELETE FROM tasks WHERE id=?", (task_id,))
        db.commit()
    if cur.rowcount == 0:
        return jsonify({"error": "Задача не найдена."}), 404
    return jsonify({"success": True})


@app.get("/api/categories")
def categories():
    return jsonify(["Работа", "Учёба", "Личное", "Здоровье"])


init_db()

if __name__ == "__main__":
    app.run(debug=True)
