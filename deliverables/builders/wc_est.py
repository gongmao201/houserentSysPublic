# -*- coding: utf-8 -*-
"""预估生成文档的“字”数：统计构建脚本中所有字符串字面量的汉字与非中文词元。"""
import ast
import re
import sys

CJK = re.compile(r"[\u4e00-\u9fff]")
TOK = re.compile(r"[\u4e00-\u9fff]|[A-Za-z0-9]+")


def estimate(path):
    src = open(path, encoding="utf-8").read()
    tree = ast.parse(src)
    docstrings = set()
    for node in ast.walk(tree):
        if isinstance(node, (ast.Module, ast.FunctionDef, ast.ClassDef)):
            body = getattr(node, "body", [])
            if body and isinstance(body[0], ast.Expr) and isinstance(getattr(body[0], "value", None), ast.Constant) \
                    and isinstance(body[0].value.value, str):
                docstrings.add(id(body[0].value))
    text = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Constant) and isinstance(node.value, str) and id(node) not in docstrings:
            text.append(node.value)
    s = "".join(text)
    cjk = len(CJK.findall(s))
    words = len(TOK.findall(s))
    return cjk, words


if __name__ == "__main__":
    for p in sys.argv[1:]:
        c, w = estimate(p)
        print(f"{p}: 汉字 {c}，按 Word 口径约 {w} 字")
