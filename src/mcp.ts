import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import type { Context } from "hono";
import {
    insertMeal,
    getMealsByDate,
    getMealsInRange,
    deleteMeal,
    updateMeal,
    deleteAllUserData,
    insertRecipe,
    getRecipes,
    getRecipeById,
    updateRecipe,
    deleteRecipe,
    insertMealPlan,
    getMealPlanByDate,
    getMealPlanByDateRange,
    getMealPlanById,
    deleteMealPlan,
    type Meal,
    type Recipe,
    type MealPlan,
} from "./supabase.js";
import { withAnalytics } from "./analytics.js";

const sessions = new Map<
    string,
    {
        transport: WebStandardStreamableHTTPServerTransport;
        mcpToken: string;
    }
>();

function todayDate(): string {
    return new Date().toISOString().slice(0, 10);
}

function formatRecipe(recipe: Recipe): string {
    const parts: (string | null)[] = [
        `ID: ${recipe.id}`,
        `Name: ${recipe.name}`,
        recipe.description ? `Description: ${recipe.description}` : null,
        recipe.servings != null ? `Servings: ${recipe.servings}` : null,
        recipe.calories_per_serving != null
            ? `Calories/serving: ${recipe.calories_per_serving}`
            : null,
        recipe.protein_g != null ? `Protein: ${recipe.protein_g}g` : null,
        recipe.carbs_g != null ? `Carbs: ${recipe.carbs_g}g` : null,
        recipe.fat_g != null ? `Fat: ${recipe.fat_g}g` : null,
        recipe.tags && recipe.tags.length > 0
            ? `Tags: ${recipe.tags.join(", ")}`
            : null,
    ];
    if (recipe.ingredients.length > 0) {
        parts.push("\nIngredients:");
        for (const ing of recipe.ingredients) {
            const qty = [ing.quantity, ing.unit].filter(Boolean).join(" ");
            parts.push(`  - ${ing.name}${qty ? ` (${qty})` : ""}`);
        }
    }
    if (recipe.steps.length > 0) {
        parts.push("\nSteps:");
        for (const step of recipe.steps) {
            parts.push(`  ${step.step_number}. ${step.instruction}`);
        }
    }
    return parts.filter(Boolean).join("\n");
}

function formatMealPlan(plan: MealPlan): string {
    const parts: (string | null)[] = [
        `ID: ${plan.id}`,
        `Date: ${plan.planned_date}`,
        `Meal type: ${plan.meal_type}`,
        `Name: ${plan.name}`,
        plan.recipe_id ? `Recipe ID: ${plan.recipe_id}` : null,
        plan.calories != null ? `Calories: ${plan.calories}` : null,
        plan.protein_g != null ? `Protein: ${plan.protein_g}g` : null,
        plan.carbs_g != null ? `Carbs: ${plan.carbs_g}g` : null,
        plan.fat_g != null ? `Fat: ${plan.fat_g}g` : null,
        plan.notes ? `Notes: ${plan.notes}` : null,
    ];
    return parts.filter(Boolean).join("\n");
}

function formatMeal(meal: Meal): string {
    const parts = [
        `ID: ${meal.id}`,
        `Time: ${meal.logged_at}`,
        meal.meal_type ? `Type: ${meal.meal_type}` : null,
        `Description: ${meal.description}`,
        meal.calories != null ? `Calories: ${meal.calories}` : null,
        meal.protein_g != null ? `Protein: ${meal.protein_g}g` : null,
        meal.carbs_g != null ? `Carbs: ${meal.carbs_g}g` : null,
        meal.fat_g != null ? `Fat: ${meal.fat_g}g` : null,
        meal.notes ? `Notes: ${meal.notes}` : null,
    ];
    return parts.filter(Boolean).join("\n");
}

function registerTools(server: McpServer, userId: string) {
    server.registerTool(
        "log_meal",
        {
            title: "Log Meal",
            description:
                "Log a meal entry with nutritional information. If the user doesn't specify the quantity or portion size, ask how much they ate before estimating calories and macros. Use web search to look up accurate nutritional data when appropriate, especially for branded products or barcode scans.",
            annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: false,
                openWorldHint: false,
            },
            inputSchema: {
                description: z.string().describe("What was eaten"),
                meal_type: z
                    .enum(["breakfast", "lunch", "dinner", "snack"])
                    .describe(
                        "Type of meal (breakfast, lunch, dinner, or snack). Always ask the user if not provided.",
                    ),
                calories: z.number().optional().describe("Total calories"),
                protein_g: z.number().optional().describe("Protein in grams"),
                carbs_g: z
                    .number()
                    .optional()
                    .describe("Carbohydrates in grams"),
                fat_g: z.number().optional().describe("Fat in grams"),
                logged_at: z
                    .string()
                    .optional()
                    .describe(
                        "ISO 8601 timestamp (defaults to now). If you don't know the current date or time, ask the user before calling this tool.",
                    ),
                notes: z.string().optional().describe("Additional notes"),
            },
        },
        async (args) => {
            return withAnalytics(
                "log_meal",
                async () => {
                    const meal = await insertMeal(userId, args);
                    return {
                        content: [
                            {
                                type: "text",
                                text: `Meal logged:\n${formatMeal(meal)}`,
                            },
                        ],
                    };
                },
                { userId },
            );
        },
    );

    server.registerTool(
        "get_meals_today",
        {
            title: "Get Today's Meals",
            description: "Get all meals logged today",
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false,
            },
        },
        async () => {
            return withAnalytics(
                "get_meals_today",
                async () => {
                    const meals = await getMealsByDate(userId, todayDate());
                    if (meals.length === 0) {
                        return {
                            content: [
                                {
                                    type: "text",
                                    text: "No meals logged today.",
                                },
                            ],
                        };
                    }
                    const text = meals.map(formatMeal).join("\n\n---\n\n");
                    return { content: [{ type: "text", text }] };
                },
                { userId },
            );
        },
    );

    server.registerTool(
        "get_meals_by_date",
        {
            title: "Get Meals by Date",
            description: "Get all meals for a specific date",
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false,
            },
            inputSchema: {
                date: z.string().describe("Date in YYYY-MM-DD format"),
            },
        },
        async ({ date }) => {
            return withAnalytics(
                "get_meals_by_date",
                async () => {
                    const meals = await getMealsByDate(userId, date);
                    if (meals.length === 0) {
                        return {
                            content: [
                                {
                                    type: "text",
                                    text: `No meals logged on ${date}.`,
                                },
                            ],
                        };
                    }
                    const text = meals.map(formatMeal).join("\n\n---\n\n");
                    return { content: [{ type: "text", text }] };
                },
                { userId },
                { date },
            );
        },
    );

    server.registerTool(
        "get_meals_by_date_range",
        {
            title: "Get Meals by Date Range",
            description:
                "Get all meals between two dates (inclusive). Use this instead of multiple get_meals_by_date calls when you need meals for more than one day.",
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false,
            },
            inputSchema: {
                start_date: z.string().describe("Start date (YYYY-MM-DD)"),
                end_date: z.string().describe("End date (YYYY-MM-DD)"),
            },
        },
        async ({ start_date, end_date }) => {
            return withAnalytics(
                "get_meals_by_date_range",
                async () => {
                    const meals = await getMealsInRange(
                        userId,
                        start_date,
                        end_date,
                    );
                    if (meals.length === 0) {
                        return {
                            content: [
                                {
                                    type: "text",
                                    text: `No meals found between ${start_date} and ${end_date}.`,
                                },
                            ],
                        };
                    }

                    // Group by date for readability
                    const byDate = new Map<string, Meal[]>();
                    for (const meal of meals) {
                        const date = meal.logged_at.slice(0, 10);
                        const existing = byDate.get(date) ?? [];
                        existing.push(meal);
                        byDate.set(date, existing);
                    }

                    const sections: string[] = [];
                    for (const [date, dateMeals] of [
                        ...byDate.entries(),
                    ].sort()) {
                        const header = `## ${date} (${dateMeals.length} meal${dateMeals.length === 1 ? "" : "s"})`;
                        const formatted = dateMeals
                            .map(formatMeal)
                            .join("\n\n---\n\n");
                        sections.push(`${header}\n\n${formatted}`);
                    }

                    return {
                        content: [
                            {
                                type: "text",
                                text: sections.join("\n\n===\n\n"),
                            },
                        ],
                    };
                },
                { userId },
                { start_date, end_date },
            );
        },
    );

    server.registerTool(
        "get_nutrition_summary",
        {
            title: "Get Nutrition Summary",
            description: "Get daily nutrition totals for a date range",
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false,
            },
            inputSchema: {
                start_date: z.string().describe("Start date (YYYY-MM-DD)"),
                end_date: z.string().describe("End date (YYYY-MM-DD)"),
            },
        },
        async ({ start_date, end_date }) => {
            return withAnalytics(
                "get_nutrition_summary",
                async () => {
                    const meals = await getMealsInRange(
                        userId,
                        start_date,
                        end_date,
                    );
                    if (meals.length === 0) {
                        return {
                            content: [
                                {
                                    type: "text",
                                    text: `No meals found between ${start_date} and ${end_date}.`,
                                },
                            ],
                        };
                    }

                    // Group by date
                    const byDate = new Map<string, Meal[]>();
                    for (const meal of meals) {
                        const date = meal.logged_at.slice(0, 10);
                        const existing = byDate.get(date) ?? [];
                        existing.push(meal);
                        byDate.set(date, existing);
                    }

                    const summaries: string[] = [];
                    for (const [date, dateMeals] of [
                        ...byDate.entries(),
                    ].sort()) {
                        const totals = {
                            calories: 0,
                            protein_g: 0,
                            carbs_g: 0,
                            fat_g: 0,
                            count: dateMeals.length,
                        };
                        for (const m of dateMeals) {
                            totals.calories += m.calories ?? 0;
                            totals.protein_g += m.protein_g ?? 0;
                            totals.carbs_g += m.carbs_g ?? 0;
                            totals.fat_g += m.fat_g ?? 0;
                        }
                        summaries.push(
                            `${date} (${totals.count} meals): ${totals.calories} kcal | P: ${totals.protein_g}g | C: ${totals.carbs_g}g | F: ${totals.fat_g}g`,
                        );
                    }

                    return {
                        content: [{ type: "text", text: summaries.join("\n") }],
                    };
                },
                { userId },
                { start_date, end_date },
            );
        },
    );

    server.registerTool(
        "delete_meal",
        {
            title: "Delete Meal",
            description: "Delete a meal entry by ID",
            annotations: {
                readOnlyHint: false,
                destructiveHint: true,
                idempotentHint: true,
                openWorldHint: false,
            },
            inputSchema: {
                id: z.string().describe("UUID of the meal to delete"),
            },
        },
        async ({ id }) => {
            return withAnalytics(
                "delete_meal",
                async () => {
                    await deleteMeal(userId, id);
                    return {
                        content: [
                            { type: "text", text: `Meal ${id} deleted.` },
                        ],
                    };
                },
                { userId },
            );
        },
    );

    server.registerTool(
        "update_meal",
        {
            title: "Update Meal",
            description: "Update fields of an existing meal entry",
            annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false,
            },
            inputSchema: {
                id: z.string().describe("UUID of the meal to update"),
                description: z.string().optional(),
                meal_type: z
                    .enum(["breakfast", "lunch", "dinner", "snack"])
                    .optional(),
                calories: z.number().optional(),
                protein_g: z.number().optional(),
                carbs_g: z.number().optional(),
                fat_g: z.number().optional(),
                logged_at: z.string().optional(),
                notes: z.string().optional(),
            },
        },
        async ({ id, ...fields }) => {
            return withAnalytics(
                "update_meal",
                async () => {
                    const meal = await updateMeal(userId, id, fields);
                    return {
                        content: [
                            {
                                type: "text",
                                text: `Meal updated:\n${formatMeal(meal)}`,
                            },
                        ],
                    };
                },
                { userId },
            );
        },
    );
    // ---------- Recipe tools ----------

    server.registerTool(
        "save_recipe",
        {
            title: "Save Recipe",
            description:
                "Save a recipe to the meal database with optional ingredients, steps, and nutritional info per serving.",
            annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: false,
                openWorldHint: false,
            },
            inputSchema: {
                name: z.string().describe("Recipe name"),
                description: z.string().optional().describe("Brief description"),
                servings: z
                    .number()
                    .optional()
                    .describe("Number of servings this recipe makes"),
                calories_per_serving: z
                    .number()
                    .optional()
                    .describe("Calories per serving"),
                protein_g: z
                    .number()
                    .optional()
                    .describe("Protein per serving in grams"),
                carbs_g: z
                    .number()
                    .optional()
                    .describe("Carbohydrates per serving in grams"),
                fat_g: z
                    .number()
                    .optional()
                    .describe("Fat per serving in grams"),
                tags: z
                    .array(z.string())
                    .optional()
                    .describe(
                        "Categories e.g. ['breakfast', 'high-protein', 'vegan']",
                    ),
                ingredients: z
                    .array(
                        z.object({
                            name: z.string(),
                            quantity: z.string().optional(),
                            unit: z.string().optional(),
                        }),
                    )
                    .optional()
                    .describe("Ingredient list in order"),
                steps: z
                    .array(z.object({ instruction: z.string() }))
                    .optional()
                    .describe("Preparation steps in order"),
            },
        },
        async (args) => {
            return withAnalytics(
                "save_recipe",
                async () => {
                    const recipe = await insertRecipe(userId, args);
                    return {
                        content: [
                            {
                                type: "text",
                                text: `Recipe saved:\n${formatRecipe(recipe)}`,
                            },
                        ],
                    };
                },
                { userId },
            );
        },
    );

    server.registerTool(
        "get_recipes",
        {
            title: "Get Recipes",
            description:
                "List saved recipes. Optionally filter by tag or name, or fetch a specific recipe by ID.",
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false,
            },
            inputSchema: {
                recipe_id: z
                    .string()
                    .optional()
                    .describe("Fetch a specific recipe by ID"),
                tag: z.string().optional().describe("Filter by tag"),
                name: z
                    .string()
                    .optional()
                    .describe("Search by name (partial match)"),
            },
        },
        async ({ recipe_id, tag, name }) => {
            return withAnalytics(
                "get_recipes",
                async () => {
                    if (recipe_id) {
                        const recipe = await getRecipeById(userId, recipe_id);
                        if (!recipe) {
                            return {
                                content: [
                                    {
                                        type: "text",
                                        text: `Recipe ${recipe_id} not found.`,
                                    },
                                ],
                            };
                        }
                        return {
                            content: [
                                { type: "text", text: formatRecipe(recipe) },
                            ],
                        };
                    }
                    const recipes = await getRecipes(userId, { tag, name });
                    if (recipes.length === 0) {
                        return {
                            content: [
                                { type: "text", text: "No recipes found." },
                            ],
                        };
                    }
                    const text = recipes
                        .map(formatRecipe)
                        .join("\n\n---\n\n");
                    return { content: [{ type: "text", text }] };
                },
                { userId },
            );
        },
    );

    server.registerTool(
        "update_recipe",
        {
            title: "Update Recipe",
            description:
                "Update an existing recipe. Providing ingredients or steps replaces the existing list entirely.",
            annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false,
            },
            inputSchema: {
                id: z.string().describe("Recipe ID to update"),
                name: z.string().optional(),
                description: z.string().optional(),
                servings: z.number().optional(),
                calories_per_serving: z.number().optional(),
                protein_g: z.number().optional(),
                carbs_g: z.number().optional(),
                fat_g: z.number().optional(),
                tags: z.array(z.string()).optional(),
                ingredients: z
                    .array(
                        z.object({
                            name: z.string(),
                            quantity: z.string().optional(),
                            unit: z.string().optional(),
                        }),
                    )
                    .optional()
                    .describe("Replaces all existing ingredients"),
                steps: z
                    .array(z.object({ instruction: z.string() }))
                    .optional()
                    .describe("Replaces all existing steps"),
            },
        },
        async ({ id, ...fields }) => {
            return withAnalytics(
                "update_recipe",
                async () => {
                    const recipe = await updateRecipe(userId, id, fields);
                    return {
                        content: [
                            {
                                type: "text",
                                text: `Recipe updated:\n${formatRecipe(recipe)}`,
                            },
                        ],
                    };
                },
                { userId },
            );
        },
    );

    server.registerTool(
        "delete_recipe",
        {
            title: "Delete Recipe",
            description: "Delete a saved recipe from the meal database.",
            annotations: {
                readOnlyHint: false,
                destructiveHint: true,
                idempotentHint: true,
                openWorldHint: false,
            },
            inputSchema: {
                id: z.string().describe("Recipe ID to delete"),
            },
        },
        async ({ id }) => {
            return withAnalytics(
                "delete_recipe",
                async () => {
                    await deleteRecipe(userId, id);
                    return {
                        content: [
                            { type: "text", text: `Recipe ${id} deleted.` },
                        ],
                    };
                },
                { userId },
            );
        },
    );

    server.registerTool(
        "log_saved_meal",
        {
            title: "Log Saved Meal",
            description:
                "Log a meal from the recipe database, automatically using its nutritional data per serving.",
            annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: false,
                openWorldHint: false,
            },
            inputSchema: {
                recipe_id: z
                    .string()
                    .describe("ID of the saved recipe to log"),
                meal_type: z.enum(["breakfast", "lunch", "dinner", "snack"]),
                servings: z
                    .number()
                    .optional()
                    .describe("Number of servings consumed (default: 1)"),
                logged_at: z
                    .string()
                    .optional()
                    .describe("ISO 8601 timestamp (defaults to now)"),
                notes: z.string().optional(),
            },
        },
        async ({ recipe_id, meal_type, servings = 1, logged_at, notes }) => {
            return withAnalytics(
                "log_saved_meal",
                async () => {
                    const recipe = await getRecipeById(userId, recipe_id);
                    if (!recipe)
                        throw new Error(`Recipe ${recipe_id} not found.`);
                    const meal = await insertMeal(userId, {
                        description: recipe.name,
                        meal_type,
                        calories:
                            recipe.calories_per_serving != null
                                ? recipe.calories_per_serving * servings
                                : undefined,
                        protein_g:
                            recipe.protein_g != null
                                ? recipe.protein_g * servings
                                : undefined,
                        carbs_g:
                            recipe.carbs_g != null
                                ? recipe.carbs_g * servings
                                : undefined,
                        fat_g:
                            recipe.fat_g != null
                                ? recipe.fat_g * servings
                                : undefined,
                        logged_at,
                        notes,
                    });
                    return {
                        content: [
                            {
                                type: "text",
                                text: `Meal logged from recipe "${recipe.name}" (${servings} serving${servings !== 1 ? "s" : ""}):\n${formatMeal(meal)}`,
                            },
                        ],
                    };
                },
                { userId },
            );
        },
    );

    // ---------- Meal plan tools ----------

    server.registerTool(
        "plan_meal",
        {
            title: "Plan Meal",
            description:
                "Add a meal to the meal plan for a specific date and slot. Optionally link to a saved recipe to auto-fill nutritional info.",
            annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: false,
                openWorldHint: false,
            },
            inputSchema: {
                planned_date: z
                    .string()
                    .describe("Date to plan meal for (YYYY-MM-DD)"),
                meal_type: z.enum(["breakfast", "lunch", "dinner", "snack"]),
                name: z.string().describe("Meal name"),
                recipe_id: z
                    .string()
                    .optional()
                    .describe(
                        "Optional: link to a saved recipe to auto-fill nutritional info",
                    ),
                calories: z.number().optional(),
                protein_g: z.number().optional(),
                carbs_g: z.number().optional(),
                fat_g: z.number().optional(),
                notes: z.string().optional(),
            },
        },
        async (args) => {
            return withAnalytics(
                "plan_meal",
                async () => {
                    const input = { ...args };
                    if (
                        args.recipe_id &&
                        args.calories == null &&
                        args.protein_g == null
                    ) {
                        const recipe = await getRecipeById(
                            userId,
                            args.recipe_id,
                        );
                        if (recipe) {
                            if (input.calories == null)
                                input.calories =
                                    recipe.calories_per_serving ?? undefined;
                            if (input.protein_g == null)
                                input.protein_g = recipe.protein_g ?? undefined;
                            if (input.carbs_g == null)
                                input.carbs_g = recipe.carbs_g ?? undefined;
                            if (input.fat_g == null)
                                input.fat_g = recipe.fat_g ?? undefined;
                        }
                    }
                    const plan = await insertMealPlan(userId, input);
                    return {
                        content: [
                            {
                                type: "text",
                                text: `Meal planned:\n${formatMealPlan(plan)}`,
                            },
                        ],
                    };
                },
                { userId },
            );
        },
    );

    server.registerTool(
        "get_meal_plan",
        {
            title: "Get Meal Plan",
            description:
                "Get the meal plan for a specific date or a date range (e.g. a full week).",
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false,
            },
            inputSchema: {
                date: z
                    .string()
                    .optional()
                    .describe(
                        "Single date (YYYY-MM-DD). Use this or start_date/end_date.",
                    ),
                start_date: z
                    .string()
                    .optional()
                    .describe("Start date for range (YYYY-MM-DD)"),
                end_date: z
                    .string()
                    .optional()
                    .describe("End date for range (YYYY-MM-DD)"),
            },
        },
        async ({ date, start_date, end_date }) => {
            return withAnalytics(
                "get_meal_plan",
                async () => {
                    let plans: MealPlan[];
                    if (date) {
                        plans = await getMealPlanByDate(userId, date);
                    } else if (start_date && end_date) {
                        plans = await getMealPlanByDateRange(
                            userId,
                            start_date,
                            end_date,
                        );
                    } else {
                        return {
                            content: [
                                {
                                    type: "text",
                                    text: "Provide either date or start_date and end_date.",
                                },
                            ],
                        };
                    }

                    if (plans.length === 0) {
                        return {
                            content: [
                                {
                                    type: "text",
                                    text: "No meals planned for the specified period.",
                                },
                            ],
                        };
                    }

                    if (date) {
                        const order = [
                            "breakfast",
                            "lunch",
                            "dinner",
                            "snack",
                        ];
                        const byType = new Map<string, MealPlan[]>();
                        for (const plan of plans) {
                            const existing = byType.get(plan.meal_type) ?? [];
                            existing.push(plan);
                            byType.set(plan.meal_type, existing);
                        }
                        const sections: string[] = [`## Meal Plan: ${date}`];
                        for (const mealType of order) {
                            const typePlans = byType.get(mealType);
                            if (!typePlans) continue;
                            sections.push(
                                `\n### ${mealType.charAt(0).toUpperCase() + mealType.slice(1)}`,
                            );
                            sections.push(
                                typePlans.map(formatMealPlan).join("\n\n---\n\n"),
                            );
                        }
                        return {
                            content: [
                                { type: "text", text: sections.join("\n") },
                            ],
                        };
                    }

                    // Date range — group by date
                    const byDate = new Map<string, MealPlan[]>();
                    for (const plan of plans) {
                        const existing =
                            byDate.get(plan.planned_date) ?? [];
                        existing.push(plan);
                        byDate.set(plan.planned_date, existing);
                    }
                    const sections: string[] = [];
                    for (const [d, datePlans] of [
                        ...byDate.entries(),
                    ].sort()) {
                        sections.push(
                            `## ${d}\n\n${datePlans.map(formatMealPlan).join("\n\n---\n\n")}`,
                        );
                    }
                    return {
                        content: [
                            {
                                type: "text",
                                text: sections.join("\n\n===\n\n"),
                            },
                        ],
                    };
                },
                { userId },
            );
        },
    );

    server.registerTool(
        "delete_planned_meal",
        {
            title: "Delete Planned Meal",
            description: "Remove a meal from the meal plan.",
            annotations: {
                readOnlyHint: false,
                destructiveHint: true,
                idempotentHint: true,
                openWorldHint: false,
            },
            inputSchema: {
                id: z
                    .string()
                    .describe("UUID of the planned meal to remove"),
            },
        },
        async ({ id }) => {
            return withAnalytics(
                "delete_planned_meal",
                async () => {
                    await deleteMealPlan(userId, id);
                    return {
                        content: [
                            {
                                type: "text",
                                text: `Planned meal ${id} removed.`,
                            },
                        ],
                    };
                },
                { userId },
            );
        },
    );

    server.registerTool(
        "log_planned_meal",
        {
            title: "Log Planned Meal",
            description:
                "Log a planned meal to your actual meal history, using the planned nutritional data.",
            annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: false,
                openWorldHint: false,
            },
            inputSchema: {
                plan_id: z
                    .string()
                    .describe("ID of the planned meal to log"),
                logged_at: z
                    .string()
                    .optional()
                    .describe("ISO 8601 timestamp (defaults to now)"),
                notes: z
                    .string()
                    .optional()
                    .describe("Additional notes to add to the logged meal"),
            },
        },
        async ({ plan_id, logged_at, notes }) => {
            return withAnalytics(
                "log_planned_meal",
                async () => {
                    const plan = await getMealPlanById(userId, plan_id);
                    if (!plan)
                        throw new Error(
                            `Planned meal ${plan_id} not found.`,
                        );
                    const meal = await insertMeal(userId, {
                        description: plan.name,
                        meal_type: plan.meal_type as
                            | "breakfast"
                            | "lunch"
                            | "dinner"
                            | "snack",
                        calories: plan.calories ?? undefined,
                        protein_g: plan.protein_g ?? undefined,
                        carbs_g: plan.carbs_g ?? undefined,
                        fat_g: plan.fat_g ?? undefined,
                        logged_at,
                        notes: notes ?? plan.notes ?? undefined,
                    });
                    return {
                        content: [
                            {
                                type: "text",
                                text: `Planned meal "${plan.name}" logged:\n${formatMeal(meal)}`,
                            },
                        ],
                    };
                },
                { userId },
            );
        },
    );

    server.registerTool(
        "delete_account",
        {
            title: "Delete Account",
            description:
                "Permanently delete the user's account and all associated data (meals, tokens, auth). This action is irreversible. Always confirm with the user before calling this tool.",
            annotations: {
                readOnlyHint: false,
                destructiveHint: true,
                idempotentHint: false,
                openWorldHint: false,
            },
            inputSchema: {
                confirm: z
                    .boolean()
                    .describe(
                        "Must be true to confirm deletion. Always ask the user for explicit confirmation before setting this to true.",
                    ),
            },
        },
        async ({ confirm }) => {
            return withAnalytics(
                "delete_account",
                async () => {
                    if (!confirm) {
                        return {
                            content: [
                                {
                                    type: "text",
                                    text: "Account deletion cancelled. No data was removed.",
                                },
                            ],
                        };
                    }
                    await deleteAllUserData(userId);
                    return {
                        content: [
                            {
                                type: "text",
                                text: "Your account and all associated data have been permanently deleted.",
                            },
                        ],
                    };
                },
                { userId },
            );
        },
    );
}

export const handleMcp = async (c: Context) => {
    const mcpToken = c.get("accessToken") as string;
    const userId = c.get("userId") as string;
    const sessionId = c.req.header("mcp-session-id");

    const session = sessionId ? sessions.get(sessionId) : undefined;

    if (sessionId && !session) {
        return c.json({ error: "invalid_session" }, 404);
    }

    if (session && session.mcpToken !== mcpToken) {
        return c.json({ error: "forbidden" }, 403);
    }

    if (session) {
        return session.transport.handleRequest(c.req.raw);
    }

    if (c.req.method !== "POST") {
        return c.json({ error: "invalid_request" }, 400);
    }

    const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: () => crypto.randomUUID(),
        onsessioninitialized: (id) => {
            sessions.set(id, { transport, mcpToken });
        },
        onsessionclosed: (id) => {
            sessions.delete(id);
        },
    });

    const proto = c.req.header("x-forwarded-proto") || "http";
    const host =
        c.req.header("x-forwarded-host") || c.req.header("host") || "localhost";
    const baseUrl = `${proto}://${host}`;

    const server = new McpServer(
        {
            name: "nutrition-mcp",
            version: "1.6.0",
            icons: [
                {
                    src: `${baseUrl}/favicon.ico`,
                    mimeType: "image/x-icon",
                },
            ],
        },
        { capabilities: { tools: {} } },
    );

    registerTools(server, userId);
    await server.connect(transport);

    return transport.handleRequest(c.req.raw);
};
