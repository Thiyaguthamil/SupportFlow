import os
from dotenv import load_dotenv
import mysql.connector
import pandas as pd

load_dotenv()

DB_CONFIG = {
    'host': os.getenv('DB_HOST', 'localhost'),
    'port': int(os.getenv('DB_PORT', '3306')),
    'user': os.getenv('DB_USER', 'root'),
    'password': os.getenv('DB_PASSWORD', ''),
    'database': os.getenv('DB_NAME', 'supportflow'),
}

def get_connection():
    return mysql.connector.connect(**DB_CONFIG)

def load_tickets() -> pd.DataFrame:
    query = """
    SELECT t.*, c.name as category_name,
           cu.first_name as customer_first, cu.last_name as customer_last,
           au.first_name as agent_first, au.last_name as agent_last
    FROM tickets t
    JOIN categories c ON t.category_id = c.id
    JOIN users cu ON t.customer_id = cu.id
    LEFT JOIN users au ON t.assigned_agent_id = au.id
    """
    conn = get_connection()
    try:
        return pd.read_sql(query, conn)
    finally:
        conn.close()

def load_messages() -> pd.DataFrame:
    query = """
    SELECT tm.*, u.first_name, u.last_name, u.role
    FROM ticket_messages tm
    JOIN users u ON tm.sender_id = u.id
    """
    conn = get_connection()
    try:
        return pd.read_sql(query, conn)
    finally:
        conn.close()

def load_events() -> pd.DataFrame:
    query = """
    SELECT te.*, u.first_name, u.last_name
    FROM ticket_events te
    LEFT JOIN users u ON te.user_id = u.id
    """
    conn = get_connection()
    try:
        return pd.read_sql(query, conn)
    finally:
        conn.close()

def load_feedback() -> pd.DataFrame:
    query = """
    SELECT f.*, u.first_name, u.last_name
    FROM feedback f
    JOIN users u ON f.customer_id = u.id
    """
    conn = get_connection()
    try:
        return pd.read_sql(query, conn)
    finally:
        conn.close()