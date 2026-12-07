ALTER TABLE public.assignments
    ADD COLUMN gradescope_assignment_path text,
    ADD CONSTRAINT assignments_gradescope_assignment_path_check CHECK (
        gradescope_assignment_path ~ '^/courses/[0-9]+/assignments/[0-9]+(/submissions/[0-9]+)?$'
    );
